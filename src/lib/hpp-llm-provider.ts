/**
 * Phase 8I — Provider LLM (Adapter Pattern) — audit 8I §6, D-P8-1 implémenté.
 *
 * Rôle : isoler l'appel au fournisseur LLM derrière un contrat unique
 * `complete()`. Remplacer de provider ne touche QUE ce fichier — l'assistant
 * (`hpp-ai-assistant.ts`), la route API et les tests restent inchangés.
 *
 * Décision direction 8I : NVIDIA NIM (remplace le plan Groq D-P8-1 initial —
 * clé fournie le 2026-12-28, modèle gratuit nemotron-3.5-super-vl-120b-a12b).
 * API OpenAI-compatible : https://integrate.api.nvidia.com/v1/chat/completions.
 *
 * Sécurité cardinale (§2 8D-3, préservée) : le provider ne voit QUE les
 * messages construits par buildAssistantContext (whitelist numérique 0 PII).
 * BACKEND ONLY — jamais importé côté client (comme z-ai-web-dev-sdk avant lui).
 *
 * Comportement en l'absence de provider (HPP_LLM_PROVIDER non configuré ou
 * NVIDIA_API_KEY absente) : `currentLlmProviderName()` retourne null et
 * `chatAssistant` bascule sur le fallback rule-based existant — filet 8D-3
 * intact, 0 régression, rollback = retirer la variable d'env.
 *
 * Connaissances mesurées en smoke réel 2026-12-28 (key validée) :
 *  - HTTP 200 · p50 ≈ 3 s · p95 ≈ 7 s (441 tokens de raisonnement, ≤ 15 s OK)
 *  - le modèle est un modèle de raisonnement : `reasoning_content` séparé du
 *    `content` ; d'éventuels blocs <think> inline sont strippés ;
 *  - `max_tokens` doit couvrir raisonnement + réponse (défaut 1500).
 *
 * Phase 8K-B2 (P0-3.b) — ajout du mode STREAMING (SSE) : `streamWithNvidia`
 * (stream:true) émet chaque delta de contenu au fil de l'eau via onToken ; les
 * blocs <think> inline sont filtrés PROGRESSIVEMENT (makeThinkFilter, tags
 * coupés entre deux deltas gérés) ; le mode bloc `completeWithNvidia` reste
 * inchangé (kill switch HPP_AI_STREAM=off → bloc complet).
 */

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LlmCompleteOptions {
  timeoutMs?: number
  temperature?: number
  maxTokens?: number
}

export interface LlmCompletion {
  content: string
  provider: string
  model: string
  tokensIn: number
  tokensOut: number
}

export const NVIDIA_BASE_URL = process.env.HPP_NVIDIA_BASE_URL ?? 'https://integrate.api.nvidia.com/v1'
export const NVIDIA_DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b'
export const DEFAULT_TEMPERATURE = 0.3
export const DEFAULT_MAX_TOKENS = 1500

/** Blocs de raisonnement inline (certains Nemotron les émettent dans content). */
const THINK_RE = /<think>[\s\S]*?<\/think>/gi
const THINK_OPEN = '<think>'
const THINK_CLOSE = '</think>'

/** Type du filtre progressif <think> (feed + flush final). */
export interface ThinkFilter {
  (delta: string): void
  /** Émet le résidu porté (fragments de tag incomplets) — appelé en fin de flux. */
  flush(): void
}

/**
 * Filtre progressif des blocs <think> inline (streaming) — n'émet que le
 * contenu hors raisonnement, y compris quand un tag est coupé entre deux
 * deltas ("<thi" + "nk>…"). Insensible à la casse. Le flush final émet le
 * résidu (un « <thi » orphelin est du texte littéral, sans danger au rendu).
 */
export function makeThinkFilter(onToken: (delta: string) => void): ThinkFilter {
  let inside = false
  let carry = ''
  const feed = (delta: string) => {
    let s = carry + delta
    carry = ''
    while (s.length > 0) {
      if (inside) {
        const end = s.toLowerCase().indexOf(THINK_CLOSE)
        if (end === -1) {
          const keep = Math.min(s.length, THINK_CLOSE.length - 1)
          carry = s.slice(s.length - keep)
          s = ''
        } else {
          s = s.slice(end + THINK_CLOSE.length)
          inside = false
        }
      } else {
        const start = s.toLowerCase().indexOf(THINK_OPEN)
        if (start === -1) {
          let cut = s.length
          const maxKeep = Math.min(s.length, THINK_OPEN.length - 1)
          for (let k = maxKeep; k >= 1; k--) {
            if (THINK_OPEN.startsWith(s.slice(s.length - k).toLowerCase())) {
              cut = s.length - k
              break
            }
          }
          if (cut > 0) onToken(s.slice(0, cut))
          carry = s.slice(cut)
          s = ''
        } else {
          if (start > 0) onToken(s.slice(0, start))
          s = s.slice(start + THINK_OPEN.length)
          inside = true
        }
      }
    }
  }
  const filter = feed as ThinkFilter
  filter.flush = () => {
    if (carry) {
      const rest = carry
      carry = ''
      onToken(rest)
    }
  }
  return filter
}

/** Retire les blocs <think> et les balises fermantes orphelines d'un content. */
export function stripThinkBlocks(text: string): string {
  return text
    .replace(THINK_RE, '')
    .replace(/<\/?think>/gi, '')
    .trim()
}

/**
 * Provider actif de cette exécution — null = indisponible (fallback 8D-3).
 * Lecture à CHAQUE appel (testable : les tests stubbent process.env).
 */
export function currentLlmProviderName(): string | null {
  const p = (process.env.HPP_LLM_PROVIDER ?? '').trim().toLowerCase()
  if (p === 'nvidia' && process.env.NVIDIA_API_KEY) return 'nvidia'
  return null
}

interface NvidiaChoiceMessage {
  role?: string
  content?: string | null
  reasoning_content?: string | null
}

interface NvidiaResponse {
  model?: string
  choices?: { message?: NvidiaChoiceMessage }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

/**
 * Appel NVIDIA NIM (OpenAI-compatible) — throw sur toute anomalie :
 * clé absente, HTTP ≠ 200, timeout, réponse vide après strip. Le catch de
 * `chatAssistant` transforme toute erreur en fallback rule-based (HTTP 200,
 * réponse toujours disponible).
 */
export async function completeWithNvidia(messages: LlmMessage[], options: LlmCompleteOptions = {}): Promise<LlmCompletion> {
  const apiKey = process.env.NVIDIA_API_KEY
  if (!apiKey) throw new Error('NVIDIA_API_KEY absente')
  const model = process.env.HPP_NVIDIA_MODEL?.trim() || NVIDIA_DEFAULT_MODEL
  const timeoutMs = options.timeoutMs ?? 15_000
  const startedAt = Date.now()

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${NVIDIA_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? DEFAULT_TEMPERATURE,
        max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS,
        stream: false,
      }),
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`NVIDIA HTTP ${res.status}${body ? ` — ${body.slice(0, 200)}` : ''}`)
    }
    const data = (await res.json()) as NvidiaResponse
    const raw = data.choices?.[0]?.message?.content ?? ''
    const content = stripThinkBlocks(raw)
    if (!content) throw new Error('Réponse LLM vide (raisonnement consumé ou refus)')
    return {
      content,
      provider: 'nvidia',
      model: data.model ?? model,
      tokensIn: data.usage?.prompt_tokens ?? 0,
      tokensOut: data.usage?.completion_tokens ?? 0,
    }
  } finally {
    clearTimeout(timer)
    void startedAt
  }
}

/** Point d'entrée unique de l'assistant : dispatch par HPP_LLM_PROVIDER. */
export async function completeLlm(messages: LlmMessage[], options: LlmCompleteOptions = {}): Promise<LlmCompletion> {
  const name = currentLlmProviderName()
  if (name === 'nvidia') return completeWithNvidia(messages, options)
  throw new Error(`LLM provider indisponible (${name ?? 'aucun'})`)
}

// ---------- Phase 8K-B2 — streaming (P0-3.b) ----------

export interface LlmStreamOptions extends LlmCompleteOptions {
  /** Appelé pour chaque delta de contenu émis (hors blocs <think>). */
  onToken: (delta: string) => void
}

export interface LlmStreamResult {
  content: string
  provider: string
  model: string
}

/**
 * NVIDIA stream:true (SSE OpenAI-compatible) — les deltas `content` sont
 * émis au fil de l'eau via onToken (filtrés des blocs <think>). Le canal
 * `reasoning_content` n'est PAS transmis (raisonnement jamais exposé 8I).
 * Throw sur toute anomalie (clé absente, HTTP ≠ 200, timeout, flux vide) —
 * l'appelant (streamChatAssistant) transforme en fallback rule-based.
 */
export async function streamWithNvidia(messages: LlmMessage[], options: LlmStreamOptions): Promise<LlmStreamResult> {
  const apiKey = process.env.NVIDIA_API_KEY
  if (!apiKey) throw new Error('NVIDIA_API_KEY absente')
  const model = process.env.HPP_NVIDIA_MODEL?.trim() || NVIDIA_DEFAULT_MODEL
  const timeoutMs = options.timeoutMs ?? 15_000

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${NVIDIA_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? DEFAULT_TEMPERATURE,
        max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS,
        stream: true,
      }),
      signal: controller.signal,
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`NVIDIA HTTP ${res.status}${body ? ` — ${body.slice(0, 200)}` : ''}`)
    }
    if (!res.body) throw new Error('NVIDIA stream : body absent')

    let full = ''
    const filter = makeThinkFilter((d) => {
      full += d
      options.onToken(d)
    })
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let finished = false
    while (!finished) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let sep: number
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const rawEvent = buffer.slice(0, sep)
        buffer = buffer.slice(sep + 2)
        for (const line of rawEvent.split('\n')) {
          if (!line.startsWith('data:')) continue
          const data = line.slice(5).trim()
          if (data === '[DONE]') {
            finished = true
            break
          }
          if (!data) continue
          try {
            const j = JSON.parse(data) as { choices?: { delta?: { content?: string | null } }[] }
            const delta = j.choices?.[0]?.delta?.content
            if (delta) filter(delta)
          } catch {
            /* ligne keep-alive ou JSON partiel — ignorée */
          }
        }
        if (finished) break
      }
    }
    filter.flush()
    const content = stripThinkBlocks(full)
    if (!content) throw new Error('Réponse LLM vide (raisonnement consumé ou refus)')
    return { content, provider: 'nvidia', model }
  } finally {
    clearTimeout(timer)
  }
}

/** Point d'entrée streaming : dispatch par HPP_LLM_PROVIDER (mêmes règles que completeLlm). */
export async function streamLlm(messages: LlmMessage[], options: LlmStreamOptions): Promise<LlmStreamResult> {
  const name = currentLlmProviderName()
  if (name === 'nvidia') return streamWithNvidia(messages, options)
  throw new Error(`LLM provider indisponible (${name ?? 'aucun'})`)
}
