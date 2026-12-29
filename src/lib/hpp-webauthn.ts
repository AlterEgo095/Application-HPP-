/**
 * WebAuthn / biométrie (Phase 6.5, D20) — Face ID / empreinte digitale.
 * Via @simplewebauthn/server v14. RP ID = hpph.net (ou HPP_RP_ID), origin = https://<rpID>.
 *
 * Sécurité (verrouillée — interdits 3) :
 * - Challenge généré SERVEUR (32 bytes crypto aléatoires, base64url), stocké en DB
 *   (WebAuthnChallenge), TTL 5 min — JAMAIS transmis au client autrement que dans les options.
 * - Usage UNIQUE : consommation atomique par deleteMany — si count = 0, challenge
 *   inconnu / expiré / déjà utilisé → 401.
 * - Anti-replay : `counter` vérifié strictement croissant à chaque assertion + lastUsedAt.
 * - Isolation : un credential n'est manipulable que par son propriétaire (routes 403 + audit).
 */
import { randomBytes } from 'crypto'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type AuthenticatorTransport,
} from '@simplewebauthn/server'
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

export const CHALLENGE_TTL_MS = 5 * 60 * 1000 // 5 min

export function rpID(): string {
  return process.env.HPP_RP_ID ?? 'hpph.net'
}

export function rpOrigin(): string {
  return process.env.HPP_RP_ORIGIN ?? `https://${rpID()}`
}

export interface StoredCredential {
  id: string
  userId: string
  credentialId: string
  publicKey: string // base64 (COSE EC2)
  counter: number
  transports: string | null // CSV
  deviceName: string | null
  lastUsedAt: Date | null
  createdAt: Date
}

// ---------- Challenge (serveur, usage unique, TTL 5 min) ----------

/** Émet un challenge stocké en DB (lie à un user + un scope). Retourne la valeur base64url. */
export async function issueChallenge(userId: string | null, scope: 'REGISTER' | 'LOGIN'): Promise<string> {
  // hygiène : purge des challenges échus (best effort)
  await db.webAuthnChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => undefined)
  const challenge = randomBytes(32).toString('base64url')
  await db.webAuthnChallenge.create({
    data: { challenge, userId, scope, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) },
  })
  return challenge
}

/**
 * Consomme atomiquement un challenge (scope attendu + non expiré + jamais utilisé).
 * → userId lié si OK, null si inconnu / expiré / déjà consommé.
 */
export async function consumeChallenge(
  challenge: string,
  expectedScope: 'REGISTER' | 'LOGIN',
): Promise<string | null> {
  const row = await db.webAuthnChallenge.findFirst({
    where: { challenge, scope: expectedScope, expiresAt: { gt: new Date() }, usedAt: null },
  })
  if (!row) return null
  // Consommation atomique : suppression conditionnelle — un seul concurrent gagne,
  // les autres obtiennent count = 0 (challenge déjà utilisé).
  const del = await db.webAuthnChallenge.deleteMany({ where: { id: row.id, usedAt: null } })
  if (del.count !== 1) return null
  return row.userId
}

// ---------- Registre (register) ----------

export async function generateRegisterOptions(user: { id: string; email: string }): Promise<Record<string, unknown>> {
  const existing = await db.webAuthnCredential.findMany({
    where: { userId: user.id },
    select: { credentialId: true, transports: true },
  })
  const options = await generateRegistrationOptions({
    rpName: 'HPP Import-Export',
    rpID: rpID(),
    userID: new TextEncoder().encode(user.id),
    userName: user.email,
    userDisplayName: user.email,
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({
      id: c.credentialId,
      transports: parseTransports(c.transports),
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'required', // biométrie obligatoire (Face ID / empreinte / PIN device)
    },
  })
  const challenge = await issueChallenge(user.id, 'REGISTER')
  options.challenge = challenge
  return options as unknown as Record<string, unknown>
}

export interface VerifiedRegistration {
  credentialId: string
  publicKey: string // base64
  counter: number
  transports: string | null
}

/** Vérifie une attestation d'enrôlement. expectedChallenge = challenge consommé côté serveur. */
export async function verifyRegistration(
  attestation: RegistrationResponseJSON,
  expectedChallenge: string,
): Promise<VerifiedRegistration> {
  let result: Awaited<ReturnType<typeof verifyRegistrationResponse>>
  try {
    result = await verifyRegistrationResponse({
      response: attestation,
      expectedChallenge,
      expectedOrigin: rpOrigin(),
      expectedRPID: rpID(),
      requireUserVerification: true,
    })
  } catch {
    // attestation malformée / crypto invalide → 401 (jamais 500)
    throw new HttpError(401, 'WEBAUTHN_VERIFY_FAILED', 'Vérification biométrique échouée')
  }
  if (!result.verified || !result.registrationInfo) {
    throw new HttpError(401, 'WEBAUTHN_VERIFY_FAILED', 'Vérification biométrique échouée')
  }
  const cred = result.registrationInfo.credential
  return {
    credentialId: cred.id,
    publicKey: Buffer.from(cred.publicKey).toString('base64'),
    counter: cred.counter,
    transports: cred.transports?.length ? cred.transports.join(',') : null,
  }
}

// ---------- Authentification (login) ----------

export async function generateLoginOptionsForEmail(email: string): Promise<{ userId: string; options: Record<string, unknown> }> {
  const user = await db.user.findUnique({
    where: { email: email.toLowerCase() },
    select: { id: true, isActive: true, role: true, webauthnCredentials: { select: { credentialId: true, transports: true } } },
  })
  if (!user || !user.isActive || user.role !== 'CLIENT' || user.webauthnCredentials.length === 0) {
    // Réponse volontairement générique (pas d'énumération de comptes)
    throw new HttpError(401, 'WEBAUTHN_NOT_AVAILABLE', 'Connexion biométrique indisponible pour ce compte')
  }
  const options = await generateAuthenticationOptions({
    rpID: rpID(),
    userVerification: 'required',
    allowCredentials: user.webauthnCredentials.map((c) => ({
      id: c.credentialId,
      transports: parseTransports(c.transports),
    })),
  })
  const challenge = await issueChallenge(user.id, 'LOGIN')
  options.challenge = challenge
  return { userId: user.id, options: options as unknown as Record<string, unknown> }
}

export interface LoginVerifyResult {
  userId: string
  credentialId: string
}

/**
 * Vérifie une assertion de login : challenge consommé + credential connu du user
 * + signature valide + counter strictement croissant (anti-replay).
 */
export async function verifyLogin(
  userId: string,
  assertion: AuthenticationResponseJSON,
  expectedChallenge: string,
): Promise<LoginVerifyResult> {
  const stored = await db.webAuthnCredential.findFirst({
    where: { credentialId: assertion.id, userId },
  })
  if (!stored) {
    await writeAuditLog({ actorId: userId, action: 'WEBAUTHN_LOGIN_FAILED', entity: 'WebAuthnCredential', meta: { reason: 'unknown_credential' } })
    throw new HttpError(401, 'WEBAUTHN_VERIFY_FAILED', 'Vérification biométrique échouée')
  }
  let result: Awaited<ReturnType<typeof verifyAuthenticationResponse>>
  try {
    result = await verifyAuthenticationResponse({
      response: assertion,
      expectedChallenge,
      expectedOrigin: rpOrigin(),
      expectedRPID: rpID(),
      requireUserVerification: true,
      credential: {
        id: stored.credentialId,
        publicKey: new Uint8Array(Buffer.from(stored.publicKey, 'base64')),
        counter: stored.counter,
        transports: parseTransports(stored.transports),
      },
    })
  } catch {
    await writeAuditLog({ actorId: userId, action: 'WEBAUTHN_LOGIN_FAILED', entity: 'WebAuthnCredential', entityId: stored.id, meta: { reason: 'malformed' } })
    throw new HttpError(401, 'WEBAUTHN_VERIFY_FAILED', 'Vérification biométrique échouée')
  }
  if (!result.verified || !result.authenticationInfo) {
    await writeAuditLog({ actorId: userId, action: 'WEBAUTHN_LOGIN_FAILED', entity: 'WebAuthnCredential', entityId: stored.id, meta: { reason: 'signature' } })
    throw new HttpError(401, 'WEBAUTHN_VERIFY_FAILED', 'Vérification biométrique échouée')
  }
  const { newCounter } = result.authenticationInfo
  if (newCounter <= stored.counter && stored.counter > 0) {
    // replay détecté (clone d'authenticator) — credential révoqué par prudence
    await db.webAuthnCredential.delete({ where: { id: stored.id } })
    await writeAuditLog({ actorId: userId, action: 'WEBAUTHN_LOGIN_FAILED', entity: 'WebAuthnCredential', entityId: stored.id, meta: { reason: 'counter_replay', newCounter, stored: stored.counter } })
    throw new HttpError(401, 'WEBAUTHN_REPLAY', 'Authentificateur suspect — clé révoquée, réenrôlement requis')
  }
  await db.webAuthnCredential.update({
    where: { id: stored.id },
    data: { counter: newCounter, lastUsedAt: new Date() },
  })
  return { userId, credentialId: stored.credentialId }
}

// ---------- Gestion des credentials (profil) ----------

export async function listCredentials(userId: string) {
  return db.webAuthnCredential.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, deviceName: true, transports: true, createdAt: true, lastUsedAt: true },
  })
}

/** Retire un credential — strict ownership (→ null si hors périmètre). */
export async function removeCredential(userId: string, credentialRowId: string): Promise<boolean> {
  const cred = await db.webAuthnCredential.findUnique({ where: { id: credentialRowId } })
  if (!cred) return false
  if (cred.userId !== userId) return false
  await db.webAuthnCredential.delete({ where: { id: credentialRowId } })
  await writeAuditLog({
    actorId: userId,
    action: 'WEBAUTHN_REMOVED',
    entity: 'WebAuthnCredential',
    entityId: credentialRowId,
    meta: { credentialId: cred.credentialId.slice(0, 12) },
  })
  return true
}

// ---------- Utilitaires ----------

function parseTransports(csv: string | null | undefined): AuthenticatorTransport[] | undefined {
  if (!csv) return undefined
  const list = csv.split(',').map((t) => t.trim()).filter(Boolean)
  return list.length ? (list as AuthenticatorTransport[]) : undefined
}

/** Libellé appareil lisible depuis le User-Agent (ex : "iPhone · Safari"). */
export function deviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Appareil'
  const ua = userAgent.toLowerCase()
  const device = ua.includes('iphone')
    ? 'iPhone'
    : ua.includes('ipad')
      ? 'iPad'
      : ua.includes('android')
        ? 'Android'
        : ua.includes('macintosh')
          ? 'Mac'
          : ua.includes('windows')
            ? 'PC Windows'
            : ua.includes('linux')
              ? 'Linux'
              : 'Appareil'
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('chrome') && !ua.includes('chromium')
      ? 'Chrome'
      : ua.includes('firefox')
        ? 'Firefox'
        : ua.includes('safari') && !ua.includes('chrome')
          ? 'Safari'
          : 'Navigateur'
  return `${device} · ${browser}`
}
