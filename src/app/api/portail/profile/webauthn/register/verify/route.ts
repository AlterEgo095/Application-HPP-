/** WebAuthn (Phase 6.5) — vérification de l'attestation + enregistrement du credential. */
import { NextResponse, type NextRequest } from 'next/server'
import type { RegistrationResponseJSON } from '@simplewebauthn/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { consumeChallenge, verifyRegistration, deviceLabel } from '@/lib/hpp-webauthn'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const userId = g.session.session.sub
    const attestation = (await req.json().catch(() => null)) as RegistrationResponseJSON | null
    if (!attestation || typeof attestation.id !== 'string' || typeof attestation.response?.clientDataJSON !== 'string') {
      throw new HttpError(400, 'VALIDATION', 'Réponse WebAuthn invalide')
    }

    // Le challenge réel (source de vérité) vit dans clientDataJSON
    const expectedChallenge = extractChallengeFromClientData(attestation.response.clientDataJSON)
    if (!expectedChallenge) throw new HttpError(400, 'WEBAUTHN_MALFORMED', 'clientDataJSON illisible')

    // 1. Challenge consommé atomiquement (usage unique + TTL 5 min + scope REGISTER)
    const challengeOwner = await consumeChallenge(expectedChallenge, 'REGISTER')
    if (!challengeOwner || challengeOwner !== userId) {
      await writeAuditLog({ actorId: userId, action: 'WEBAUTHN_LOGIN_FAILED', entity: 'WebAuthnChallenge', meta: { reason: 'challenge_invalid', scope: 'REGISTER' } })
      throw new HttpError(401, 'WEBAUTHN_CHALLENGE_INVALID', 'Challenge invalide ou expiré — réessayez')
    }

    // 2. Vérification cryptographique de l'attestation
    const verified = await verifyRegistration(attestation, expectedChallenge)

    // 3. Un credentialId ne peut pas être réutilisé (même par un autre compte)
    const clash = await db.webAuthnCredential.findUnique({ where: { credentialId: verified.credentialId }, select: { userId: true } })
    if (clash) {
      throw new HttpError(409, 'WEBAUTHN_ALREADY_REGISTERED', 'Cette clé biométrique est déjà enregistrée')
    }

    await db.webAuthnCredential.create({
      data: {
        userId,
        credentialId: verified.credentialId,
        publicKey: verified.publicKey,
        counter: verified.counter,
        transports: verified.transports,
        deviceName: deviceLabel(req.headers.get('user-agent')),
      },
    })
    await writeAuditLog({ actorId: userId, actorRole: 'CLIENT', action: 'WEBAUTHN_REGISTERED', entity: 'WebAuthnCredential', meta: { device: deviceLabel(req.headers.get('user-agent')) } })
    return NextResponse.json({ ok: true, verified: true }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Extrait le challenge du clientDataJSON base64url (source de vérité, jamais le body brut). */
function extractChallengeFromClientData(clientDataJSON: string): string | null {
  try {
    const json = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8')) as { challenge?: string }
    return typeof json.challenge === 'string' ? json.challenge : null
  } catch {
    return null
  }
}
