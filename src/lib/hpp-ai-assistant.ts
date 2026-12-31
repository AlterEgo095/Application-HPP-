/**
 * Phase 8D-3 — Assistant IA chat (D-P8D-5=A, page D-P8D-6=A).
 * Phase 8I — cœur LLM remplacé : z-ai-web-dev-sdk (dev-only, prod dégradée)
 * → adapter `hpp-llm-provider.ts` (NVIDIA NIM, décision direction 2026-12-28).
 *
 * Sécurité cardinale (§2 8D-3) : **0 PII vers le LLM** — buildAssistantContext
 * retourne UNIQUEMENT des agrégats numériques + noms de clients (jamais email,
 * téléphone, adresse, montant nominatif). Un test asserting dédié parcourt le
 * payload sérialisé et échoue au moindre pattern email/téléphone.
 *
 * - RBAC : ADMIN = stats globales · COMMERCIAL = SES clients seulement
 *   (scope assignedToUserId — même prédicat que /api/gestion/my-clients).
 * - Kill switch : HPP_AI_ASSISTANT=off → fallback rule-based immédiat.
 * - Timeout 15 s (AbortController provider) → fallback rule-based
 *   (réponse toujours disponible).
 * - Audit côté route : AI_CHAT_REQUEST metadata only (textLength, fallbackUsed,
 *   iaAvailable, durationMs, provider) — JAMAIS le contenu du message ni de
 *   la réponse.
 * - Rate limit 10/min/user (bucket 'ai-assistant', appliqué côté route).
 * - Audit 8I §3.1 corrigé : payload contexte avec `currency: 'USD'` (fin de
 *   l'hallucination « € ») et prompt système en `role:'system'`.
 */
import { db } from '@/lib/db'
import { completeLlm, currentLlmProviderName, streamLlm, type LlmMessage } from '@/lib/hpp-llm-provider'

// ---------- Contexte (whitelist numérique) ----------

export interface AssistantStats {
  clientsTotal: number
  quotesPending: number
  invoicesUnpaid: number
  invoicesOverdue: number
  shipmentsInTransit: number
  revenueMonth: number
  revenueLastMonth: number
  recentActivity: number
}

export interface AssistantTopClient {
  name: string
  revenue: number
}

export interface AssistantContext {
  scope: 'GLOBAL' | 'PORTEFEUILLE'
  stats: AssistantStats
  topClients: AssistantTopClient[]
  generatedAt: string
}

const round2 = (n: number) => Math.round(n * 100) / 100

function monthStart(offsetMonths = 0): Date {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + offsetMonths)
  d.setUTCHours(0, 0, 0, 0)
  return d
}

/**
 * Contexte agrégé du user — NUMÉRIQUE UNIQUEMENT + noms (pas d'email/phone/
 * adresse). ADMIN → périmètre global ; COMMERCIAL → ses clients assignés.
 */
export async function buildAssistantContext(userId: string, role: string): Promise<AssistantContext> {
  const isGlobal = role === 'ADMIN'
  // Scope COMMERCIAL : clients assignés (param ?1 = userId, ?2 = isGlobal)
  const scopeFilter = '(cl."assignedToUserId" = ?1 OR ?2 = 1)'
  const isGlobalFlag = isGlobal ? 1 : 0

  const [clientsTotal, quotesPending, shipmentsInTransit, revenueRows, topClientsRows, recentActivity, unpaidRow, overdueRow] = await Promise.all([
    db.client.count({
      where: { archivedAt: null, ...(isGlobal ? {} : { assignedToUserId: userId }) },
    }),
    db.quote.count({
      where: { status: { in: ['DRAFT', 'SENT'] }, ...(isGlobal ? {} : { client: { assignedToUserId: userId } }) },
    }),
    db.shipment.count({
      where: { status: 'IN_TRANSIT', ...(isGlobal ? {} : { client: { assignedToUserId: userId } }) },
    }),
    db.$queryRawUnsafe<{ currency: string; month: number | bigint; revenue: number }[]>(
      `SELECT p."currency" as currency,
              CASE WHEN p."paidAt" >= ?3 THEN 0 ELSE 1 END as month,
              SUM(p."amount") as revenue
       FROM "Payment" p JOIN "Client" cl ON cl."id" = p."clientId"
       WHERE p."status" = 'COMPLETED' AND p."paidAt" >= ?4 AND ${scopeFilter}
       GROUP BY 1, 2`,
      // INC-8H-3 : Prisma stocke DateTime en INTEGER (epoch ms) sous SQLite.
      // Les paramètres ISO-8601 TEXT rendaient la comparaison INTEGER >= TEXT
      // toujours fausse (ordre de types SQLite) → revenueMonth figé à 0.
      // Correctif : paramètres epoch ms (INTEGER) alignés sur le stockage.
      userId, isGlobalFlag, monthStart(0).getTime(), monthStart(-1).getTime(),
    ),
    db.$queryRawUnsafe<{ name: string; revenue: number }[]>(
      `SELECT cl."name" as name, SUM(p."amount") as revenue
       FROM "Payment" p JOIN "Client" cl ON cl."id" = p."clientId"
       WHERE p."status" = 'COMPLETED' AND ${scopeFilter}
       GROUP BY cl."id", cl."name" ORDER BY revenue DESC LIMIT 5`,
      userId, isGlobalFlag,
    ),
    db.auditLog.count({
      where: {
        createdAt: { gte: new Date(Date.now() - 24 * 3600_000) },
        ...(isGlobal ? {} : { actorId: userId }),
      },
    }),
    // Impayées = ISSUED avec montant restant > 0 ; retard = dueAt dépassée
    db.$queryRawUnsafe<{ c: number }[]>(
      `SELECT COUNT(*) as c FROM "Invoice" i JOIN "Client" cl ON cl."id" = i."clientId"
       WHERE i."status" = 'ISSUED' AND i."amountPaid" < i."total" AND ${scopeFilter}`,
      userId, isGlobalFlag,
    ),
    db.$queryRawUnsafe<{ c: number }[]>(
      `SELECT COUNT(*) as c FROM "Invoice" i JOIN "Client" cl ON cl."id" = i."clientId"
       WHERE i."status" = 'ISSUED' AND i."amountPaid" < i."total" AND i."dueAt" IS NOT NULL AND i."dueAt" < ?3 AND ${scopeFilter}`,
      // INC-8H-3 : même bug INTEGER vs TEXT — le paramètre ISO rendait la
      // condition toujours vraie (toutes les impayées comptées en retard).
      userId, isGlobalFlag, new Date().getTime(),
    ),
  ])

  let revenueMonth = 0
  let revenueLastMonth = 0
  // Devise principale = USD (convention plateforme) — agrégat mono-devise USD.
  // INC-8H-3 (2e couche) : `CASE WHEN … THEN 0 ELSE 1 END` est une expression
  // INTEGER → Prisma/SQLite retourne un BigInt. `r.month === 0` (égalité
  // stricte BigInt vs number) était toujours faux → revenueMonth figé à 0.
  // Number() normalise BigInt | number | string.
  for (const r of revenueRows) {
    if (r.currency === 'USD') {
      if (Number(r.month) === 0) revenueMonth += Number(r.revenue)
      else revenueLastMonth += Number(r.revenue)
    }
  }

  return {
    scope: isGlobal ? 'GLOBAL' : 'PORTEFEUILLE',
    stats: {
      clientsTotal,
      quotesPending,
      invoicesUnpaid: Number(unpaidRow[0]?.c ?? 0),
      invoicesOverdue: Number(overdueRow[0]?.c ?? 0),
      shipmentsInTransit,
      revenueMonth: round2(revenueMonth),
      revenueLastMonth: round2(revenueLastMonth),
      recentActivity,
    },
    topClients: topClientsRows.map((r) => ({ name: r.name, revenue: round2(Number(r.revenue)) })),
    generatedAt: new Date().toISOString(),
  }
}

// ---------- Chat (adapter LLM + fallback rule-based) ----------

export const ASSISTANT_SUGGESTIONS = [
  'Résumé du jour',
  'Clients à relancer',
  'Top 5 clients',
  'Factures impayées',
  'Expéditions en transit',
] as const

const SYSTEM_PROMPT = `Tu es l'assistant logistique HPP. Tu aides l'équipe avec des données AGRÉGÉES uniquement (compteurs, totaux, noms de clients). Tu ne demandes JAMAIS de données personnelles identifiantes (email, téléphone, adresse d'un client) et tu refuses poliment si on t'en demande. Tu réponds en français, de manière concise et professionnelle (3 phrases max sauf liste demandée). Utilise les chiffres du contexte fourni — n'invente jamais de nombre.`

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatOptions {
  history?: ChatTurn[]
  timeoutMs?: number
}

export interface ChatResult {
  response: string
  suggestions: string[]
  fallbackUsed: boolean
  iaAvailable: boolean
  /** Métriques metadata-only (audit 8I B-4) — jamais le contenu. */
  durationMs?: number
  provider?: string
  model?: string
}

// ---------- Legacy SDK z-ai SUPPRIMÉ phase 8I (dérive D-P8-1 corrigée) ----------

const truncate = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s)

/** History sanitizée : rôles valides, max 10 tours, contenu tronqué 1000. */
function sanitizeHistory(history?: ChatTurn[]): LlmMessage[] {
  return (history ?? [])
    .filter((h) => (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string' && h.content.trim())
    .slice(-10)
    .map((h) => ({ role: h.role, content: truncate(h.content.trim(), 1000) }))
}

/** Messages LLM — prompt système + contexte whitelist numérique + history + question. */
function buildLlmMessages(message: string, context: AssistantContext, history: LlmMessage[]): LlmMessage[] {
  // Whitelist 0 PII : devise explicite (audit 8I) + agrégats numériques + noms.
  const contextPayload = JSON.stringify({ currency: 'USD', stats: context.stats, topClients: context.topClients, scope: context.scope })
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'system', content: `Contexte agrégé (JSON, numérique uniquement, devise USD) : ${contextPayload}` },
    ...history,
    { role: 'user', content: truncate(message.trim(), 1000) },
  ]
}

/** Fallback rule-based — basé STRICTEMENT sur les stats du contexte. */
export function ruleBasedFallback(message: string, context: AssistantContext): ChatResult {
  const s = context.stats
  const m = message.toLowerCase()
  const topList = context.topClients.length
    ? context.topClients.map((c, i) => `${i + 1}. ${c.name} — ${c.revenue.toFixed(0)} USD`).join('\n')
    : 'Aucun client avec paiement enregistré.'
  let response: string
  if (/relan[c]|retard|impay[ée]e?s?.*relance/.test(m)) {
    response = `${s.invoicesUnpaid} facture(s) impayée(s) dont ${s.invoicesOverdue} en retard nécessitent une relance. Concentrez-vous d'abord sur les retards, puis sur les plus gros montants du portefeuille.`
  } else if (/top|meilleur|client/.test(m)) {
    response = `Top clients par chiffre d'affaires encaissé :\n${topList}`
  } else if (/impay|facture/.test(m)) {
    response = `Il y a ${s.invoicesUnpaid} facture(s) impayée(s), dont ${s.invoicesOverdue} en retard. CA encaissé ce mois : ${s.revenueMonth.toFixed(2)} USD (mois dernier : ${s.revenueLastMonth.toFixed(2)} USD).`
  } else if (/colis|exp[ée]dition|transit|livrais/.test(m)) {
    response = `${s.shipmentsInTransit} colis sont actuellement en transit sur un portefeuille de ${s.clientsTotal} client(s) actifs.`
  } else if (/r[ée]sum|jour|bord|activit[ée]|stats|statistique/.test(m)) {
    response = `Résumé du jour : ${s.clientsTotal} client(s) actif(s), ${s.quotesPending} devis en attente, ${s.invoicesUnpaid} facture(s) impayée(s) dont ${s.invoicesOverdue} en retard, ${s.shipmentsInTransit} colis en transit. CA du mois : ${s.revenueMonth.toFixed(2)} USD (${s.revenueLastMonth.toFixed(2)} le mois dernier). ${s.recentActivity} action(s) enregistrée(s) sur 24 h.`
  } else {
    response = `Voici un aperçu de votre activité : ${s.clientsTotal} client(s), ${s.quotesPending} devis en attente, ${s.invoicesUnpaid} facture(s) impayée(s), ${s.shipmentsInTransit} colis en transit. Posez-moi une question sur ces chiffres (résumé, relances, top clients…).`
  }
  return { response, suggestions: [...ASSISTANT_SUGGESTIONS], fallbackUsed: true, iaAvailable: false }
}

/**
 * Chat assistant : provider LLM (15 s max) → fallback rule-based si
 * KO/timeout/kill switch/provider non configuré. La réponse est TOUJOURS
 * disponible (iaAvailable flag en méta). Prompt système et contexte en
 * `role:'system'` (audit 8I §3.1 — adhérence instructions renforcée) ;
 * devise explicite dans le payload (fin de l'hallucination « € »).
 */
export async function chatAssistant(message: string, context: AssistantContext, options: ChatOptions = {}): Promise<ChatResult> {
  const suggestions = [...ASSISTANT_SUGGESTIONS]
  if (process.env.HPP_AI_ASSISTANT === 'off') {
    console.log('[hpp-ai-assistant] kill switch actif (HPP_AI_ASSISTANT=off) → fallback')
    return ruleBasedFallback(message, context)
  }
  const timeoutMs = options.timeoutMs ?? 15_000
  const startedAt = Date.now()
  try {
    if (!currentLlmProviderName()) {
      throw new Error('HPP_LLM_PROVIDER non configuré — fallback rule-based')
    }
    const history = sanitizeHistory(options.history)
    const completion = await completeLlm(buildLlmMessages(message, context, history), { timeoutMs })
    const durationMs = Date.now() - startedAt
    console.log(`[hpp-ai-assistant] LLM ok provider=${completion.provider} model=${completion.model} ${durationMs}ms (tokens in=${completion.tokensIn} out=${completion.tokensOut})`)
    return {
      response: completion.content,
      suggestions,
      fallbackUsed: false,
      iaAvailable: true,
      durationMs,
      provider: completion.provider,
      model: completion.model,
    }
  } catch (e) {
    console.error('[hpp-ai-assistant] LLM indisponible → fallback rule-based', e instanceof Error ? e.message : e)
    return ruleBasedFallback(message, context)
  }
}

// ---------- Phase 8K-B2 — streaming (P0-3.b) ----------

export interface StreamChatOptions extends ChatOptions {
  /** Appelé pour chaque delta émis par le provider (hors blocs <think>). */
  onToken: (delta: string) => void
}

/**
 * Chat assistant en STREAMING — mêmes règles que chatAssistant (kill switch
 * HPP_AI_ASSISTANT, provider dispatch, history sanitizée, whitelist 0 PII,
 * timeout 15 s) mais les deltas sont émis au fil de l'eau via onToken. Toute
 * erreur (provider non configuré, HTTP ≠ 200, timeout, flux interrompu, vide)
 * → retour du fallback rule-based COMPLET (fallbackUsed=true) : la réponse
 * est toujours disponible, la route la pousse en événement `fallback`.
 */
export async function streamChatAssistant(message: string, context: AssistantContext, options: StreamChatOptions): Promise<ChatResult> {
  const suggestions = [...ASSISTANT_SUGGESTIONS]
  if (process.env.HPP_AI_ASSISTANT === 'off') {
    console.log('[hpp-ai-assistant] kill switch actif (HPP_AI_ASSISTANT=off) → fallback')
    return ruleBasedFallback(message, context)
  }
  const timeoutMs = options.timeoutMs ?? 15_000
  const startedAt = Date.now()
  try {
    if (!currentLlmProviderName()) {
      throw new Error('HPP_LLM_PROVIDER non configuré — fallback rule-based')
    }
    const history = sanitizeHistory(options.history)
    const completion = await streamLlm(buildLlmMessages(message, context, history), {
      timeoutMs,
      onToken: options.onToken,
    })
    const durationMs = Date.now() - startedAt
    console.log(`[hpp-ai-assistant] LLM stream ok provider=${completion.provider} model=${completion.model} ${durationMs}ms`)
    return {
      response: completion.content,
      suggestions,
      fallbackUsed: false,
      iaAvailable: true,
      durationMs,
      provider: completion.provider,
      model: completion.model,
    }
  } catch (e) {
    console.error('[hpp-ai-assistant] LLM stream indisponible → fallback rule-based', e instanceof Error ? e.message : e)
    return ruleBasedFallback(message, context)
  }
}

// ---------- Phase 8E-3 — correction / reformulation de texte ----------

const TEXT_TOOLS_MAX = 4000

/** Prompt commun outils texte (correction / reformulation). */
function textToolSystem(kind: 'correct' | 'rephrase', tone?: string): string {
  const base =
    kind === 'correct'
      ? 'Tu es un correcteur professionnel. Corrige le texte : orthographe, grammaire, ponctuation et clarté. Conserve le sens, la langue et le format. Renvoie UNIQUEMENT le texte corrigé, sans commentaire.'
      : 'Tu es un rédacteur professionnel. Reformule le texte pour le rendre plus clair et professionnel, sans changer le sens ni les données factuelles. Renvoie UNIQUEMENT le texte reformulé, sans commentaire.'
  return tone ? `${base} Ton demandé : ${tone}.` : base
}

async function runTextTool(kind: 'correct' | 'rephrase', text: string, opts: Record<string, unknown> = {}): Promise<{ text: string; fallbackUsed: boolean; iaAvailable: boolean; provider?: string; model?: string }> {
  const tone = typeof opts.tone === 'string' ? opts.tone : undefined
  const input = text.trim().slice(0, TEXT_TOOLS_MAX)
  if (!input) return { text: input, fallbackUsed: true, iaAvailable: false }
  try {
    if (!currentLlmProviderName()) throw new Error('HPP_LLM_PROVIDER non configuré')
    const completion = await completeLlm(
      [
        { role: 'system', content: textToolSystem(kind, tone) },
        { role: 'user', content: input },
      ],
      { timeoutMs: 15_000 },
    )
    return { text: completion.content.trim() || input, fallbackUsed: false, iaAvailable: true, provider: completion.provider, model: completion.model }
  } catch (e) {
    console.error(`pp-ai-assistant] ${kind} LLM indisponible → texte inchangé`, e instanceof Error ? e.message : e)
    return { text: input, fallbackUsed: true, iaAvailable: false }
  }
}

/** Corrige un texte (orthographe/grammaire) via le provider LLM ; fallback = texte inchangé. */
export async function correctText(text: string, opts: Record<string, unknown> = {}) {
  const tone = typeof opts.tone === 'string' ? opts.tone : undefined
  const result = await runTextTool('correct', text, { tone })
  return result
}

/** Reformule un texte via le provider LLM ; fallback = texte inchangé. */
export async function rephraseText(text: string, opts: Record<string, unknown> = {}) {
  const tone = typeof opts.tone === 'string' ? opts.tone : undefined
  return runTextTool('rephrase', text, { tone })
}
