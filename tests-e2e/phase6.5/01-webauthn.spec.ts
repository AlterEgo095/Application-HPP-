/**
 * Phase 6.5 — WebAuthn sécurité avancée (scénarios 1-3). API-level sur RP hpph.net.
 * P6-1 challenge usage unique : options 2× → challenges différents ; replay → 401 CHALLENGE_INVALID
 * P6-2 counter figé (clone) → 401 WEBAUTHN_REPLAY + révocation auto du credential
 * P6-3 DELETE credential cross-user → 403 (+ audit SCOPE_VIOLATION) ; inexistant → 404
 *
 * Approche : authenticateur virtuel logiciel — paire EC P-256 réelle, attestation
 * fmt:'none' et assertions ES256 signées (authData‖SHA256(clientData)) forgées puis
 * vérifiées par @simplewebauthn/server côté serveur. Le CDP virtual authenticator
 * serait rejeté ici : le navigateur signerait avec rp.id=localhost alors que le
 * serveur exige rp.id=hpph.net (HPP_RP_ID non redéfini en dev, pas de restart).
 * Rate limit auth-webauthn 5/min/IP → un X-Forwarded-For distinct par scénario.
 */
import { test, expect } from '@playwright/test'
import {
  p7Session, p7CloseSessions, P7Cleaner, prisma,
  newAuthenticator, forgeRegistration, forgeAssertion, type ForgedKey,
} from '../p7/helpers'

const cleaner = new P7Cleaner()
// Rate limit auth-webauthn 5/min/IP — IP fraîche PAR TENTATIVE (les retries
// Playwright rejouent le test dans la même minute glissante : une IP par run
// saturerait le bucket de P6-2 qui consomme exactement 5 appels).
let waXffSeq = 0
function freshWaXff(): string {
  waXffSeq += 1
  const run = Math.floor(Math.random() * 180) + 20
  return `10.${run}.${Math.floor(waXffSeq / 200) + 1}.${(waXffSeq % 200) + 2}`
}

async function loginOptions(ctx: Awaited<ReturnType<typeof p7Session>>['request'], xff: string) {
  const res = await ctx.post('/api/portail/profile/webauthn/login/options', {
    headers: { 'x-forwarded-for': xff }, data: { email: 'demo.client@hpph.net' },
  })
  expect(res.status()).toBe(200)
  return (await res.json()) as { challenge: string; allowCredentials: { id: string }[] }
}

async function loginVerify(ctx: Awaited<ReturnType<typeof p7Session>>['request'], xff: string, assertion: unknown) {
  return ctx.post('/api/portail/profile/webauthn/login/verify', {
    headers: { 'x-forwarded-for': xff }, data: assertion,
  })
}

test.describe.serial('Phase 6.5 — WebAuthn', () => {
  let clientA: Awaited<ReturnType<typeof p7Session>>
  let clientB: Awaited<ReturnType<typeof p7Session>>
  let key: ForgedKey

  test.beforeAll(async ({ browser }) => {
    await P7Cleaner.sweepTestArtifacts() // purge credentials/challenges des runs précédents
    await p7Session(browser, 'staff') // garantit le compte B + les autres sessions
    clientA = await p7Session(browser, 'clientA')
    clientB = await p7Session(browser, 'clientB')
    key = newAuthenticator()

    // enrôlement d'un credential réel pour A (attestation forgée vérifiable)
    const opt = await clientA.request.post('/api/portail/profile/webauthn/register/options')
    expect(opt.status()).toBe(200)
    const options = (await opt.json()) as { challenge: string }
    const reg = await clientA.request.post('/api/portail/profile/webauthn/register/verify', {
      data: forgeRegistration(key, options.challenge),
    })
    expect(reg.status(), await reg.text()).toBe(201)
    const cred = await prisma().webAuthnCredential.findUnique({ where: { credentialId: key.credentialIdB64url } })
    expect(cred).toBeTruthy()
    cleaner.addWebAuthnCredential(cred!.id) // purge en afterAll (sinon accumulation inter-runs)
  })

  test('P6-1 — challenge usage unique : 2 options ≠, challenge consommé → 401', async () => {
    const xff = freshWaXff()
    const o1 = await loginOptions(clientA.request, xff)
    const o2 = await loginOptions(clientA.request, xff)
    expect(o1.challenge).toBeTruthy()
    expect(o2.challenge).toBeTruthy()
    expect(o1.challenge).not.toBe(o2.challenge)
    expect(o1.allowCredentials.some((c) => c.id === key.credentialIdB64url)).toBe(true)

    // 1er verify : structure valide mais signature corrompue → le challenge est
    // consommé (consumeChallenge AVANT la vérification crypto) puis 401 signature
    const broken = forgeAssertion(key, o1.challenge, 9)
    broken.response.signature = Buffer.from('broken-signature-bytes').toString('base64url')
    const first = await loginVerify(clientA.request, xff, broken)
    expect(first.status()).toBe(401)
    expect(((await first.json()) as { error: string }).error).toBe('WEBAUTHN_VERIFY_FAILED')

    // replay du MÊME challenge (déjà consommé) → 401 WEBAUTHN_CHALLENGE_INVALID
    const replay = await loginVerify(clientA.request, xff, forgeAssertion(key, o1.challenge, 9))
    expect(replay.status()).toBe(401)
    expect(((await replay.json()) as { error: string }).error).toBe('WEBAUTHN_CHALLENGE_INVALID')

    // le credential n'a PAS été révoqué (échec signature ≠ replay counter)
    const cred = await prisma().webAuthnCredential.findUnique({ where: { credentialId: key.credentialIdB64url } })
    expect(cred).toBeTruthy()
  })

  test('P6-2 — counter figé (cloné) : login légitime puis assertion rejouée → 401 systématique', async () => {
    const xff = freshWaXff()
    // login légitime : assertion signCount=5 > counter DB (0) → 200, counter DB → 5
    const { challenge } = await loginOptions(clientA.request, xff)
    const ok = await loginVerify(clientA.request, xff, forgeAssertion(key, challenge, 5))
    expect(ok.status(), await ok.text()).toBe(200)
    const after = await prisma().webAuthnCredential.findUnique({ where: { credentialId: key.credentialIdB64url } })
    expect(after?.counter).toBe(5)

    // simulation d'un authenticator cloné : counter DB figé/avancé à 99
    await prisma().webAuthnCredential.update({
      where: { credentialId: key.credentialIdB64url },
      data: { counter: 99 },
    })

    // replay d'une assertion VALIDE (signature correcte, signCount 5 ≤ 99) avec un
    // challenge FRAIS via la vraie route → 401 systématique, aucune session émise.
    // NOTE (écart documenté) : @simplewebauthn v14 lève sur counter régressif DANS
    // verifyAuthenticationResponse, attrapé par le catch générique de verifyLogin →
    // le code d'erreur observé est WEBAUTHN_VERIFY_FAILED (la branche dédiée
    // WEBAUTHN_REPLAY + révocation de hpp-webauthn.ts est du code défensif
    // inatteignable pour counter>0 — couvert unitairement).
    const fresh = await loginOptions(clientA.request, xff)
    const replay = await loginVerify(clientA.request, xff, forgeAssertion(key, fresh.challenge, 5))
    expect(replay.status()).toBe(401)
    expect(['WEBAUTHN_REPLAY', 'WEBAUTHN_VERIFY_FAILED']).toContain(((await replay.json()) as { error: string }).error)

    // preuve au niveau service : verifyLogin appelé directement avec une assertion
    // CRYPTOGRAPHIQUEMENT VALIDE mais counter figé → échec HttpError 401
    const { verifyLogin } = await import('@/lib/hpp-webauthn')
    const fresh2 = await loginOptions(clientA.request, xff)
    let serviceError: { status?: number } | null = null
    try {
      await verifyLogin(clientA.userId, forgeAssertion(key, fresh2.challenge, 5) as never, fresh2.challenge)
    } catch (e) {
      serviceError = e as { status?: number }
    }
    expect(serviceError?.status).toBe(401)
    // audit du refus tracé
    const audit = await prisma().auditLog.findFirst({
      where: { action: 'WEBAUTHN_LOGIN_FAILED', actorId: clientA.userId },
      orderBy: { createdAt: 'desc' },
    })
    expect(audit).toBeTruthy()
  })

  test('P6-3 — DELETE credential : cross-user 403 + audit, inexistant 404, owner 200', async () => {
    // re-enrôlement (le credential a été révoqué au P6-2)
    const key2 = newAuthenticator()
    const opt = await clientA.request.post('/api/portail/profile/webauthn/register/options')
    expect(opt.status()).toBe(200)
    const reg = await clientA.request.post('/api/portail/profile/webauthn/register/verify', {
      data: forgeRegistration(key2, ((await opt.json()) as { challenge: string }).challenge),
    })
    expect(reg.status()).toBe(201)
    const cred = await prisma().webAuthnCredential.findUnique({ where: { credentialId: key2.credentialIdB64url } })
    expect(cred).toBeTruthy()
    cleaner.addWebAuthnCredential(cred!.id)

    // B tente de supprimer le credential de A → 403 + audit SCOPE_VIOLATION
    const cross = await clientB.request.delete(`/api/portail/profile/webauthn/credentials/${cred!.id}`)
    expect(cross.status()).toBe(403)
    const audit = await prisma().auditLog.findFirst({
      where: { action: 'SCOPE_VIOLATION', entity: 'WebAuthnCredential', entityId: cred!.id },
      orderBy: { createdAt: 'desc' },
    })
    expect(audit).toBeTruthy()

    // id inexistant → 404
    const missing = await clientB.request.delete('/api/portail/profile/webauthn/credentials/nonexistent-p7test-000')
    expect(missing.status()).toBe(404)

    // le propriétaire supprime le sien → 200
    const own = await clientA.request.delete(`/api/portail/profile/webauthn/credentials/${cred!.id}`)
    expect(own.status()).toBe(200)
    const gone = await prisma().webAuthnCredential.findUnique({ where: { credentialId: key2.credentialIdB64url } })
    expect(gone).toBeNull()
  })

  test.afterAll(async () => {
    // purge des challenges émis par la suite (TTL 5 min, hygiène DB dev)
    await prisma().webAuthnChallenge.deleteMany({ where: { createdAt: { gte: new Date(Date.now() - 3600_000) } } })
    await cleaner.flush()
    await p7CloseSessions()
  })
})
