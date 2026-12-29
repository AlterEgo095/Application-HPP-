/** Login PORTAIL (clients) — uniquement les clients ACTIVE. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { verifyPassword, createSessionCookies } from '@/lib/hpp-auth'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'
import { writeAuditLog } from '@/lib/hpp-audit'
import { collectDeviceInfo, trackSession } from '@/lib/hpp-tracking'

const schema = z.object({ email: z.string().email(), password: z.string().min(1) })

export async function POST(req: NextRequest) {
  const ip = clientIp(req)
  if (!(await checkRateLimit('auth-login', ip))) {
    return NextResponse.json({ error: 'Trop de tentatives. Réessayez dans une minute.' }, { status: 429 })
  }
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
  const { email, password } = parsed.data

  const user = await db.user.findUnique({ where: { email: email.toLowerCase() }, include: { client: true } })
  if (!user || user.role !== 'CLIENT' || !user.isActive || !user.client) {
    await writeAuditLog({ action: 'LOGIN_FAILED', entity: 'USER', meta: { email, scope: 'PORTAIL' }, ip })
    return NextResponse.json({ error: 'Identifiants invalides' }, { status: 401 })
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    await writeAuditLog({ actorId: user.id, action: 'LOGIN_FAILED', entity: 'USER', meta: { scope: 'PORTAIL' }, ip })
    return NextResponse.json({ error: 'Identifiants invalides' }, { status: 401 })
  }
  if (user.client.status === 'PENDING') {
    return NextResponse.json(
      { error: "Votre compte est en attente d'approbation par HPP. Vous recevrez une notification dès validation." },
      { status: 403 },
    )
  }
  if (user.client.status === 'REJECTED') {
    return NextResponse.json({ error: "Votre demande d'accès a été refusée. Contactez HPP." }, { status: 403 })
  }

  await createSessionCookies(user.id, user.role, 'PORTAIL', user.client.id)
  await writeAuditLog({ actorId: user.id, actorRole: 'CLIENT', action: 'LOGIN', entity: 'USER', entityId: user.id, ip })

  // Phase 8D-2 — tracking conditionnel (D-P8D-2/4=A) : fire-and-forget, JAMAIS
  // bloquant. Consentement vérifié côté serveur (hasConsent) avant écriture —
  // sans consentement : no-op silencieux (aucune perte de service).
  const ua = req.headers.get('user-agent')
  void (async () => {
    try {
      await collectDeviceInfo(user.id, ua, { ip, actorRole: 'CLIENT' })
      await trackSession(user.id, { ip, actorRole: 'CLIENT' })
    } catch (e) {
      console.error('[login-portail] tracking ignoré (non bloquant)', e)
    }
  })()

  return NextResponse.json({ ok: true, redirect: '/portail/home' })
}
