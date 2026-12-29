/**
 * Phase 8D-3 (D-P8D-5=A) — Assistant IA chat.
 *
 * GET  : sonde RBAC + suggestions (l'UI l'utilise pour afficher/masquer la
 *        carte « Assistant IA » — l'e2e s'en sert pour la matrice 403).
 * POST : chat — { message, history? } · rate limit 10/min/user (bucket
 *        'ai-assistant') · contexte whitelist numérique · audit
 *        AI_CHAT_REQUEST METADATA ONLY (textLength, fallbackUsed,
 *        iaAvailable) — JAMAIS le contenu du message ni de la réponse.
 *
 * RBAC strict : ADMIN + COMMERCIAL uniquement — OPERATIONS → 403
 * (withGestion(['ADMIN','COMMERCIAL'])). Timeout 15 s → fallback rule-based.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { writeAuditLog } from '@/lib/hpp-audit'
import { ASSISTANT_SUGGESTIONS, buildAssistantContext, chatAssistant } from '@/lib/hpp-ai-assistant'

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
    const context = await buildAssistantContext(g.session.sub, g.session.role)
    const result = await chatAssistant(message, context, { history })

    // Audit METADATA ONLY — jamais le contenu (§2 8D-3)
    await writeAuditLog({
      actorId: g.session.sub,
      actorRole: g.session.role,
      action: 'AI_CHAT_REQUEST',
      entity: 'AssistantChat',
      meta: { textLength: message.length, historyLen: history?.length ?? 0, fallbackUsed: result.fallbackUsed, iaAvailable: result.iaAvailable },
    })
    return NextResponse.json(result)
  } catch (e) {
    return errorResponse(e)
  }
}
