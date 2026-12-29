/**
 * Phase 6.5 (Gap 1) — WebAuthn / biométrie :
 * challenge serveur usage unique (TTL 5 min), enrôlement, login anti-replay (counter),
 * credential inconnu → 401, retrait cross-user refusé.
 * @simplewebauthn/server est mocké (mission §1.3) — la crypto réelle est testée sur device.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const swa = vi.hoisted(() => ({
  generateRegistrationOptions: vi.fn(),
  verifyRegistrationResponse: vi.fn(),
  generateAuthenticationOptions: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
}))

vi.mock('@simplewebauthn/server', () => swa)

import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  consumeChallenge,
  deviceLabel,
  generateLoginOptionsForEmail,
  generateRegisterOptions,
  issueChallenge,
  listCredentials,
  removeCredential,
  verifyLogin,
  verifyRegistration,
} from '@/lib/hpp-webauthn'
import { HttpError } from '@/lib/hpp-errors'
import { hashPassword } from '@/lib/hpp-auth'

let clientAId = ''
let clientBId = ''
let userAId = ''
let userBId = ''

beforeAll(async () => {
  await cleanupDb()
  const pwd = await hashPassword('P65Pass!2026x')
  const c = await db.client.create({ data: { name: 'P65 Client', status: 'ACTIVE' } })
  clientAId = c.id
  const ua = await db.user.create({
    data: { email: `p65-client-a-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'Client A', role: 'CLIENT', clientId: clientAId },
  })
  userAId = ua.id
  const ub = await db.user.create({
    data: { email: `p65-client-b-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'Client B', role: 'CLIENT' },
  })
  userBId = ub.id
  const cB = await db.client.create({ data: { name: 'P65 Client B', status: 'ACTIVE' } })
  clientBId = cB.id
  await db.user.update({ where: { id: userBId }, data: { clientId: clientBId } })
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('WebAuthn challenge serveur', () => {
  it('challenge émis puis consommé 1× — la 2e consommation échoue (usage unique)', async () => {
    const challenge = await issueChallenge(userAId, 'REGISTER')
    expect(challenge).toBeTruthy()
    expect(await consumeChallenge(challenge, 'REGISTER')).toBe(userAId)
    expect(await consumeChallenge(challenge, 'REGISTER')).toBeNull() // déjà utilisé
  })

  it('challenge expiré → refusé (TTL 5 min)', async () => {
    const challenge = 'expired-challenge-0001'
    await db.webAuthnChallenge.create({
      data: { challenge, userId: userAId, scope: 'LOGIN', expiresAt: new Date(Date.now() - 1000) },
    })
    expect(await consumeChallenge(challenge, 'LOGIN')).toBeNull()
  })

  it('challenge mauvais scope → refusé (LOGIN vs REGISTER)', async () => {
    const challenge = await issueChallenge(userAId, 'REGISTER')
    expect(await consumeChallenge(challenge, 'LOGIN')).toBeNull()
    // nettoyage : le challenge REGISTER reste valable — on le consomme pour ne pas polluer la suite
    expect(await consumeChallenge(challenge, 'REGISTER')).toBe(userAId)
  })
})

describe('WebAuthn enrôlement', () => {
  it('options register : RP hpph.net, userVerification required, challenge émis', async () => {
    swa.generateRegistrationOptions.mockResolvedValue({
      rpID: 'hpph.net',
      challenge: 'lib-challenge',
      excludeCredentials: [],
    })
    const options = await generateRegisterOptions({ id: userAId, email: 'client-a@test.hpph.net' })
    expect(options.rpID).toBe('hpph.net')
    expect(options.challenge).toBeTruthy()
    // challenge persisté (le plus récent)
    const stored = await db.webAuthnChallenge.findFirst({ where: { userId: userAId, scope: 'REGISTER' }, orderBy: { createdAt: 'desc' } })
    expect(stored?.challenge).toBe(options.challenge)
  })

  it('attestation vérifiée → credential structuré (publicKey base64, counter, transports)', async () => {
    swa.verifyRegistrationResponse.mockResolvedValue({
      verified: true,
      registrationInfo: {
        credential: { id: 'cred-xyz', publicKey: new Uint8Array([1, 2, 3]), counter: 5, transports: ['internal'] },
      },
    })
    const r = await verifyRegistration({ id: 'cred-xyz' } as never, 'good-challenge')
    expect(r.credentialId).toBe('cred-xyz')
    expect(r.counter).toBe(5)
    expect(r.transports).toBe('internal')
    expect(Buffer.from(r.publicKey, 'base64').toString()).toBe('\u0001\u0002\u0003')
  })

  it('attestation refusée → 401 WEBAUTHN_VERIFY_FAILED', async () => {
    swa.verifyRegistrationResponse.mockResolvedValue({ verified: false })
    await expect(verifyRegistration({} as never, 'x')).rejects.toMatchObject({ status: 401, code: 'WEBAUTHN_VERIFY_FAILED' })
  })

  it('listCredentials + removeCredential cross-user → false (isolation)', async () => {
    const cred = await db.webAuthnCredential.create({
      data: { userId: userAId, credentialId: 'cred-A-device1', publicKey: 'pkA', counter: 0, deviceName: 'iPhone · Safari' },
    })
    expect((await listCredentials(userAId)).length).toBe(1)
    expect(await removeCredential(userBId, cred.id)).toBe(false) // B ne peut pas retirer A
    expect(await removeCredential(userAId, cred.id)).toBe(true)
    expect(await db.webAuthnCredential.count({ where: { userId: userAId } })).toBe(0)
  })

  it('deviceLabel lisible (UA → appareil · navigateur)', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1')).toContain('iPhone')
    expect(deviceLabel(null)).toBe('Appareil')
  })
})

describe('WebAuthn login (anti-replay)', () => {
  let credentialRowId = ''

  beforeEach(async () => {
    await db.webAuthnCredential.deleteMany()
    const cred = await db.webAuthnCredential.create({
      data: { userId: userAId, credentialId: 'cred-login-1', publicKey: 'pk-login', counter: 100, transports: 'internal,hybrid' },
    })
    credentialRowId = cred.id
  })

  it('login options par email : allowCredentials + challenge LOGIN — compte sans clé → 401', async () => {
    swa.generateAuthenticationOptions.mockResolvedValue({ challenge: 'login-lib', allowCredentials: [] })
    const { userId, options } = await generateLoginOptionsForEmail(
      (await db.user.findUnique({ where: { id: userAId } }))!.email,
    )
    expect(userId).toBe(userAId)
    expect(options.challenge).toBeTruthy()
    const stored = await db.webAuthnChallenge.findFirst({ where: { userId: userAId, scope: 'LOGIN' } })
    expect(stored).toBeTruthy()

    await expect(generateLoginOptionsForEmail('inconnu@test.hpph.net')).rejects.toMatchObject({
      status: 401,
      code: 'WEBAUTHN_NOT_AVAILABLE',
    })
  })

  it('login ok → counter mis à jour (anti-replay) + lastUsedAt', async () => {
    swa.verifyAuthenticationResponse.mockResolvedValue({ verified: true, authenticationInfo: { newCounter: 150 } })
    const r = await verifyLogin(userAId, { id: 'cred-login-1' } as never, 'challenge-ok')
    expect(r.credentialId).toBe('cred-login-1')
    const cred = await db.webAuthnCredential.findUnique({ where: { id: credentialRowId } })
    expect(cred?.counter).toBe(150)
    expect(cred?.lastUsedAt).toBeTruthy()
  })

  it('counter figé ou régressé → 401 WEBAUTHN_REPLAY + credential révoqué', async () => {
    swa.verifyAuthenticationResponse.mockResolvedValue({ verified: true, authenticationInfo: { newCounter: 100 } })
    await expect(verifyLogin(userAId, { id: 'cred-login-1' } as never, 'challenge')).rejects.toMatchObject({
      status: 401,
      code: 'WEBAUTHN_REPLAY',
    })
    expect(await db.webAuthnCredential.count({ where: { id: credentialRowId } })).toBe(0)
  })

  it('credential inconnu → 401 (jamais de vérification crypto)', async () => {
    await expect(verifyLogin(userAId, { id: 'cred-fantome' } as never, 'challenge')).rejects.toMatchObject({ status: 401 })
    expect(swa.verifyAuthenticationResponse).not.toHaveBeenCalled()
  })

  it('signature invalide → 401 WEBAUTHN_VERIFY_FAILED', async () => {
    swa.verifyAuthenticationResponse.mockResolvedValue({ verified: false })
    await expect(verifyLogin(userAId, { id: 'cred-login-1' } as never, 'challenge')).rejects.toMatchObject({
      status: 401,
      code: 'WEBAUTHN_VERIFY_FAILED',
    })
  })

  it('assertion d\u2019un credential d\u2019un autre user → 401 (isolation)', async () => {
    await db.webAuthnCredential.create({
      data: { userId: userBId, credentialId: 'cred-B', publicKey: 'pkB', counter: 0 },
    })
    await expect(verifyLogin(userAId, { id: 'cred-B' } as never, 'challenge')).rejects.toMatchObject({ status: 401 })
  })
})
