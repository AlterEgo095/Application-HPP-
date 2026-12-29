/**
 * Phase 8E-3 — POST /api/gestion/ai/correct — correction de texte.
 * RBAC : ADMIN + COMMERCIAL · Rate limit 10/min/user (bucket ai-assistant).
 * Audit AI_CORRECTION_REQUEST avec { textLength, fallbackUsed, iaAvailable }
 * — SANS le contenu (0 PII dans les logs, §7 8E).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { correctText } from '@/lib/hpp-ai-assistant'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({
  text: z.string().min(1).max(4000),
  tone: z.string().max(60).optional(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  try {
    const allowed = await checkRateLimit('ai-assistant', g.session.sub)
    if (!allowed) {
      await writeAuditLog({
        actorId: g.session.sub, actorRole: g.session.role,
        action: 'AI_CORRECTION_RATE_LIMITED', entity: 'AiAssistant', entityId: undefined, meta: { endpoint: 'correct' },
      })
      return NextResponse.json({ error: 'RATE_LIMITED', message: 'Limite de 10 corrections/minute atteinte — réessayez dans un instant' }, { status: 429 })
    }
    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const result = await correctText(parsed.data.text, { tone: parsed.data.tone })
    // Audit SANS le contenu — metadata only (§7 8E)
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role,
      action: 'AI_CORRECTION_REQUEST', entity: 'AiAssistant', entityId: undefined,
      meta: { textLength: parsed.data.text.length, fallbackUsed: result.fallbackUsed, iaAvailable: result.iaAvailable, endpoint: 'correct' },
    })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    return errorResponse(e)
  }
}
