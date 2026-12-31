/**
 * Phase 8D-3 (D-P8D-5=A) — Assistant IA chat.
 * Phase 8K-B2 (P0-3) — mode STREAMING SSE ajouté, comportement bloc inchangé.
 *
 * GET  : sonde RBAC + suggestions (l'UI l'utilise pour afficher/masquer la
 *        carte « Assistant IA » — l'e2e s'en sert pour la matrice 403).
 * POST : chat — { message, history? } · rate limit 10/min/user (bucket
 *        'ai-assistant') · contexte whitelist numérique · audit
 *        AI_CHAT_REQUEST METADATA ONLY (textLength, fallbackUsed,
 *        iaAvailable) — JAMAIS le contenu du message ni de la réponse.
 *
 * STREAMING (8K-B2) : si `Accept: text/event-stream` ET kill switch
 * HPP_AI_STREAM≠off → réponse SSE :
 *   event: open     — { ok: true }
 *   event: token    — { t: "delta" }   (au fil de l'eau, hors <think>)
 *   event: fallback — { response, suggestions } (rule-based complet, remplace)
 *   event: done     — { fallbackUsed, iaAvailable, provider?, model?,
 *                       durationMs, suggestions, mode: 'stream' }
 * Toute erreur (provider KO, timeout 15 s, flux interrompu, vide) → fallback
 * transparent : event `fallback` avec la réponse rule-based complète.
 * Kill switch HPP_AI_STREAM=off → mode bloc JSON (comportement 8D-3/8I inchangé).
 *
 * RBAC strict : ADMIN + COMMERCIAL uniquement — OPERATIONS → 403
 * (withGestion(['ADMIN','COMMERCIAL'])) — identique en streaming et en bloc.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { writeAuditLog } from '@/lib/hpp-audit'
import {
  ASSISTANT_SUGGESTIONS,
  buildAssistantContext,
  chatAssistant,
  ruleBasedFallback,
  streamChatAssistant,
} from '@/lib/hpp-ai-assistant'
import { sseResponse } from '@/lib/hpp-sse'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  return NextResponse.json({ ok: true, suggestions: ASSISTANT_SUGGESTIONS })
}

const turnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(2000),
})

const schema = z.object({
  message: z.string().min(1).max(2000),
  history: z.array(turnSchema).max(10).optional(),
})

/** Le client demande du streaming ? (8K-B2 — Accept: text/event-stream) */
function wantsEventStream(req: NextRequest): boolean {
  return (req.headers.get('accept') ?? '').includes('text/event-stream')
}

/** Méta audit commune (METADATA ONLY — jamais le contenu). */
function auditMeta(message: string, historyLen: number, fallbackUsed: boolean, durationMs: number, extra: Record<string, unknown>): Record<string, unknown> {
  return { textLength: message.length, historyLen, fallbackUsed, iaAvailable: !fallbackUsed, durationMs, ...extra }
}

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('ai-assistant', g.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      throw new HttpError(400, 'INVALID_BODY', 'Requête invalide (message requis, max 2000 caractères)')
    }
    const { message, history } = parsed.data

    // ---------- 8K-B2 : STREAMING SSE ----------
    // Kill switch HPP_AI_STREAM=off → mode bloc (branche sautée) ; le
    // kill switch global HPP_AI_ASSISTANT=off reste géré dans les helpers
    // (fallback rule-based, en bloc OU en event fallback).
    if (wantsEventStream(req) && process.env.HPP_AI_STREAM !== 'off') {
      const context = await buildAssistantContext(g.session.sub, g.session.role)
      const startedAt = Date.now()
      const encoder = new TextEncoder()
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let closed = false
          const send = (event: string, data: unknown) => {
            if (closed) return
            try {
              controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
            } catch {
              closed = true
            }
          }
          const close = () => {
            if (closed) return
            closed = true
            try {
              controller.close()
            } catch {
              /* déjà fermé */
            }
          }
          const onAbort = () => close()
          req.signal.addEventListener('abort', onAbort)
          try {
            send('open', { ok: true })
            const result = await streamChatAssistant(message, context, {
              history,
              onToken: (t) => send('token', { t }),
            })
            const durationMs = Date.now() - startedAt
            if (result.fallbackUsed) {
              // Fallback TRANSPARENT : la réponse rule-based complète remplace
              send('fallback', { response: result.response, suggestions: result.suggestions })
              send('done', { fallbackUsed: true, iaAvailable: false, durationMs, mode: 'stream' })
            } else {
              send('done', {
                fallbackUsed: false,
                iaAvailable: true,
                provider: result.provider,
                model: result.model,
                durationMs,
                suggestions: result.suggestions,
                mode: 'stream',
              })
            }
            // Audit METADATA ONLY — jamais le contenu (§2 8D-3)
            await writeAuditLog({
              actorId: g.session.sub,
              actorRole: g.session.role,
              action: 'AI_CHAT_REQUEST',
              entity: 'AssistantChat',
              meta: auditMeta(message, history?.length ?? 0, result.fallbackUsed, durationMs, { mode: 'stream', provider: result.provider }),
            })
          } catch {
            // ceinture+bretelles : streamChatAssistant ne throw pas, mais si
            // c'arrivait la réponse rule-based reste toujours disponible
            const fb = ruleBasedFallback(message, context)
            const durationMs = Date.now() - startedAt
            send('fallback', { response: fb.response, suggestions: fb.suggestions })
            send('done', { fallbackUsed: true, iaAvailable: false, durationMs, mode: 'stream' })
            try {
              await writeAuditLog({
                actorId: g.session.sub,
                actorRole: g.session.role,
                action: 'AI_CHAT_REQUEST',
                entity: 'AssistantChat',
                meta: auditMeta(message, history?.length ?? 0, true, durationMs, { mode: 'stream' }),
              })
            } catch {
              /* audit best-effort */
            }
          } finally {
            req.signal.removeEventListener('abort', onAbort)
            close()
          }
        },
      })
      return sseResponse(stream)
    }

    // ---------- Mode BLOC (8D-3/8I inchangé) ----------
    const context = await buildAssistantContext(g.session.sub, g.session.role)
    const result = await chatAssistant(message, context, { history })

    // Audit METADATA ONLY — jamais le contenu (§2 8D-3) · 8I contrat :
    // provider + durationMs (correctif pré-existant manquant, B2)
    await writeAuditLog({
      actorId: g.session.sub,
      actorRole: g.session.role,
      action: 'AI_CHAT_REQUEST',
      entity: 'AssistantChat',
      meta: {
        textLength: message.length,
        historyLen: history?.length ?? 0,
        fallbackUsed: result.fallbackUsed,
        iaAvailable: result.iaAvailable,
        provider: result.provider,
        durationMs: result.durationMs,
      },
    })
    return NextResponse.json(result)
  } catch (e) {
    return errorResponse(e)
  }
}
