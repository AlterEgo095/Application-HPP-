/**
 * WebAuthn (Phase 6.5) — vérification de l'assertion de login, route PUBLIQUE.
 * Challenge consommé (usage unique) → signature vérifiée → counter strictement croissant
 * → session émise (même flow que le login classique : JWT 2h + refresh 30j).
 * Rate limit 5/min par IP.
 */
import { NextResponse, type NextRequest } from 'next/server'
import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import { clientIp, checkRateLimit } from '@/lib/hpp-rate-limit'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { consumeChallenge, verifyLogin } from '@/lib/hpp-webauthn'
import { createSessionCookies } from '@/lib/hpp-auth'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const ip = clientIp(req)
  if (!(await checkRateLimit('auth-webauthn', ip))) {
    return NextResponse.json({ error: 'Trop de tentatives. Réessayez dans une minute.' }, { status: 429 })
  }
  try {
    const assertion = (await req.json().catch(() => null)) as AuthenticationResponseJSON | null
    if (!assertion || typeof assertion.id !== 'string' || typeof assertion.response?.clientDataJSON !== 'string') {
      throw new HttpError(400, 'VALIDATION', 'Assertion WebAuthn invalide')
    }
    const clientData = JSON.parse(Buffer.from(assertion.response.clientDataJSON, 'base64url').toString('utf8')) as { challenge?: string }
    if (typeof clientData.challenge !== 'string') throw new HttpError(400, 'WEBAUTHN_MALFORMED', 'clientDataJSON illisible')

    // 1. Challenge consommé (scope LOGIN, usage unique, TTL 5 min) → userId lié
    const userId = await consumeChallenge(clientData.challenge, 'LOGIN')
    if (!userId) {
      await writeAuditLog({ action: 'WEBAUTHN_LOGIN_FAILED', entity: 'WebAuthnChallenge', meta: { reason: 'challenge_invalid', scope: 'LOGIN' }, ip })
      throw new HttpError(401, 'WEBAUTHN_CHALLENGE_INVALID', 'Challenge invalide ou expiré — reconnectez-vous avec votre mot de passe')
    }

    // 2. Vérification cryptographique + anti-replay (counter)
    const result = await verifyLogin(userId, assertion, clientData.challenge)

    // 3. Compte toujours éligible (actif + client ACTIVE) — mêmes règles que login classique
    const user = await db.user.findUnique({ where: { id: result.userId }, include: { client: true } })
    if (!user || !user.isActive || user.role !== 'CLIENT' || !user.client) {
      await writeAuditLog({ actorId: result.userId, action: 'WEBAUTHN_LOGIN_FAILED', entity: 'USER', meta: { reason: 'account' }, ip })
      throw new HttpError(401, 'AUTH_REQUIRED', 'Compte invalide')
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

    // 4. Session émise (même mécanique que /api/auth/portail/login)
    await createSessionCookies(user.id, user.role, 'PORTAIL', user.client.id)
    await writeAuditLog({ actorId: user.id, actorRole: 'CLIENT', action: 'WEBAUTHN_LOGIN_SUCCESS', entity: 'USER', entityId: user.id, ip })
    return NextResponse.json({ ok: true, redirect: '/portail/home' })
  } catch (e) {
    return errorResponse(e)
  }
}
