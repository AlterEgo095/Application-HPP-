/**
 * WebAuthn (Phase 6.5) — options de login biométrique, route PUBLIQUE (avant auth).
 * Identifie le user par email (body), génère les allowCredentials du compte.
 * Rate limit 5/min par IP (D20 — brute force). Réponses génériques (pas d'énumération).
 */
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { clientIp, checkRateLimit } from '@/lib/hpp-rate-limit'
import { errorResponse } from '@/lib/hpp-errors'
import { generateLoginOptionsForEmail } from '@/lib/hpp-webauthn'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

const schema = z.object({ email: z.string().email() })

export async function POST(req: NextRequest) {
  const ip = clientIp(req)
  if (!(await checkRateLimit('auth-webauthn', ip))) {
    return NextResponse.json({ error: 'Trop de tentatives. Réessayez dans une minute.' }, { status: 429 })
  }
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
    const { userId, options } = await generateLoginOptionsForEmail(parsed.data.email)
    return NextResponse.json(options)
  } catch (e) {
    await writeAuditLog({ action: 'WEBAUTHN_LOGIN_FAILED', entity: 'USER', meta: { reason: 'options', email: 'redacted' }, ip })
    return errorResponse(e)
  }
}
