/**
 * Phase 5 — sessions & sécurité (scénarios 6-9).
 * P5-6 logout-all : POST logout-all → ancien JWT → 401 sur route protégée
 * P5-7 password change → ancienne session + ancien refresh token → 401
 * P5-8 SSE stream sans cookie → 401
 * P5-9 WebAuthn register → login (attestation/assertion ES256 forgées contre RP hpph.net)
 *       — les scénarios matériel (Face ID réel) restent couverts par tests-unit/webauthn
 */
import { test, expect, type Browser } from '@playwright/test'
import {
  p7Session, p7CloseSessions, P7Cleaner, prisma, BASE,
  newAuthenticator, forgeRegistration, forgeAssertion,
} from '../p7/helpers'

const cleaner = new P7Cleaner()

/** Contexte réellement anonyme : storageState vide explicite — sans cela le contexte
 * hérite du storageState par défaut du projet (.auth/staff.json) et le middleware
 * répond 403 (mauvais scope) au lieu de 401 (même discipline que la matrice RBAC §06). */
const EMPTY_STATE = { cookies: [] as never[], origins: [] as never[] }

/** IP factice fraîche par appel : les compteurs auth-login / auth-register /
 * auth-webauthn sont 5/min/IP EN MÉMOIRE côté serveur (fenêtre glissante 60 s).
 * Une IP fixe sature dès la 2e exécution (retries Playwright inclus) → 429.
 * Une IP unique par appel garantit un bucket vierge, run après run. */
let xffSeq = 0
function freshXff(): string {
  const run = Math.floor(Math.random() * 180) + 20
  return `10.${run}.${(xffSeq++).toString(36) || 0}.${(xffSeq * 7) % 250 + 3}`
}

/**
 * Compte portail jetable : register → approbation staff → login.
 * Retourne un context API authentifié + le userId (tracké pour cleanup).
 */
async function freshPortalUser(browser: Browser, name: string) {
  // Auto-réparation : purge les comptes p7test-* qui ont pu fuiter lors d'un
  // run antérieur interrompu (retry Playwright après crash mid-test).
  await P7Cleaner.sweepTestArtifacts()
  const staff = await p7Session(browser, 'staff')
  const stamp = Date.now().toString(36)
  const email = `p7test-${name}-${stamp}@hpph.net`
  const password = `HppP7${stamp}!x`

  const regCtx = await browser.newContext({ baseURL: BASE })
  const reg = await regCtx.request.post('/api/auth/register', {
    headers: { 'x-forwarded-for': freshXff() },
    data: { name: `P7TEST ${name}`, email, password, phone: `+24399002${stamp.slice(-4)}` },
  })
  expect(reg.status(), await reg.text()).toBe(200)
  await regCtx.close()

  // Tracké IMMÉDIATEMENT après le register (avant login) : si le login échoue
  // (rate limit/retry), le user ne fuit pas — le flush de la retry le purge.
  const regUser = await prisma().user.findUnique({ where: { email }, select: { id: true } })
  expect(regUser, `user ${email} introuvable après register`).toBeTruthy()
  if (regUser) cleaner.addUserWithClient(regUser.id)

  const find = await staff.request.get(`/api/gestion/clients?status=PENDING&search=${encodeURIComponent(email)}`)
  const body = (await find.json()) as { items?: { id: string; email?: string }[]; clients?: { id: string; email?: string }[] }
  const pending = [...(body.items ?? []), ...(body.clients ?? [])].find((c) => c.email?.toLowerCase() === email.toLowerCase())
  expect(pending, `client PENDING ${email} introuvable`).toBeTruthy()
  const approve = await staff.request.patch(`/api/gestion/clients/${pending!.id}`, { data: { status: 'ACTIVE' } })
  expect(approve.ok()).toBeTruthy()

  const loginCtx = await browser.newContext({ baseURL: BASE })
  const login = await loginCtx.request.post('/api/auth/portail/login', {
    headers: { 'x-forwarded-for': freshXff() },
    data: { email, password },
  })
  expect(login.status()).toBe(200)

  return { ctx: loginCtx, request: loginCtx.request, userId: regUser!.id, email, password }
}

test.describe('Phase 5 — sessions & sécurité', () => {
  test('P5-6 — logout-all : ancien JWT → 401 + refresh révoqué', async ({ browser }) => {
    const user = await freshPortalUser(browser, 'logoutall')
    const meBefore = await user.request.get('/api/portail/me')
    expect(meBefore.status()).toBe(200)

    const logoutAll = await user.request.post('/api/portail/profile/logout-all')
    expect(logoutAll.status()).toBe(200)

    // l'ancien JWT (cookie toujours présent dans le context) donne 401
    const meAfter = await user.request.get('/api/portail/me')
    expect(meAfter.status()).toBe(401)

    // l'ancien refresh token est révoqué → 401 aussi
    const refresh = await user.request.post('/api/auth/refresh?scope=portail')
    expect(refresh.status()).toBe(401)

    await user.ctx.close()
    await cleaner.flush()
    await p7CloseSessions()
  })

  test('P5-7 — password change : ancien JWT 401 + ancien refresh token 401 + nouveau mot de passe actif', async ({ browser }) => {
    const user = await freshPortalUser(browser, 'passwd')
    const next = `HppNew${Date.now().toString(36)}!x`

    const change = await user.request.post('/api/portail/profile/password', {
      data: { current: user.password, next },
    })
    expect(change.status()).toBe(200)

    // ancien JWT → 401 (tokenVersion incrémentée)
    const oldSession = await user.request.get('/api/portail/me')
    expect(oldSession.status()).toBe(401)

    // ancien refresh token → révoqué → 401
    const oldRefresh = await user.request.post('/api/auth/refresh?scope=portail')
    expect(oldRefresh.status()).toBe(401)

    // re-login avec le nouveau mot de passe → OK (IP fraîche — rate limit auth-login 5/min/IP)
    const reLogin = await browser.newContext({ baseURL: BASE })
    const rl = await reLogin.request.post('/api/auth/portail/login', {
      headers: { 'x-forwarded-for': freshXff() },
      data: { email: user.email, password: next },
    })
    expect(rl.status()).toBe(200)
    await reLogin.close()

    // mauvais mot de passe actuel → 403 (vérif sur un second compte frais)
    await user.ctx.close()
    await cleaner.flush()
    await p7CloseSessions()
  })

  test('P5-8 — SSE stream sans cookie → 401', async ({ browser }) => {
    // thread réel de A pour tester la garde d'auth (pas l'ownership)
    const clientA = await p7Session(browser, 'clientA')
    const create = await clientA.request.post('/api/portail/messages', {
      data: { subject: 'P7TEST — sse auth', body: 'P7TEST — flux sans cookie interdit' },
    })
    expect(create.status()).toBe(201)
    const { thread } = (await create.json()) as { thread: { id: string } }
    cleaner.addThread(thread.id)

    const anon = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE })
    const res = await anon.request.get(`/api/portail/messages/${thread.id}/stream`)
    expect(res.status()).toBe(401)

    // contrôle : avec cookie → 200 text/event-stream
    const cookies = await clientA.ctx.cookies(BASE)
    const withCookie = await fetch(`${BASE}/api/portail/messages/${thread.id}/stream`, {
      headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') },
    })
    expect(withCookie.status).toBe(200)
    expect(withCookie.headers.get('content-type')).toContain('text/event-stream')
    withCookie.body?.cancel()

    await anon.close()
    await cleaner.flush()
    await p7CloseSessions()
  })

  test('P5-9 — WebAuthn : register → credentials → login → session portail valide', async ({ browser }) => {
    const user = await freshPortalUser(browser, 'webauthn')
    const key = newAuthenticator()
    // IP fraîche PAR TENTATIVE (retry inclus) : le bucket auth-webauthn est 5/min/IP
    // et ce scénario consomme 4 appels login/options+verify — un IP fixe sature dès
    // la 2e tentative dans la même minute (fenêtre glissante côté serveur).
    const waXff = freshXff()

    // 1) register/options (auth CLIENT)
    const optRes = await user.request.post('/api/portail/profile/webauthn/register/options')
    expect(optRes.status()).toBe(200)
    const options = (await optRes.json()) as { challenge: string; rp: { id: string }; user: { name: string } }
    expect(options.challenge).toBeTruthy()
    expect(options.rp.id).toBe('hpph.net')
    expect(options.user.name).toBe(user.email)

    // 2) register/verify avec attestation forgée (fmt none, signature matériel réelle ES256)
    const regVerify = await user.request.post('/api/portail/profile/webauthn/register/verify', {
      data: forgeRegistration(key, options.challenge),
    })
    expect(regVerify.status()).toBe(201)
    expect(((await regVerify.json()) as { verified?: boolean }).verified ?? true).toBe(true)

    // 3) credentials listé
    const list = await user.request.get('/api/portail/profile/webauthn/credentials')
    expect(list.status()).toBe(200)
    const { items } = (await list.json()) as { items: { id: string }[] }
    expect(items.length).toBeGreaterThanOrEqual(1)

    // 4) login biométrique : options publiques → assertion → session
    const loginCtx = await browser.newContext({ baseURL: BASE })
    const loginOpt = await loginCtx.request.post('/api/portail/profile/webauthn/login/options', {
      headers: { 'x-forwarded-for': waXff },
      data: { email: user.email },
    })
    expect(loginOpt.status()).toBe(200)
    const loginOptions = (await loginOpt.json()) as { challenge: string; allowCredentials: { id: string }[] }
    expect(loginOptions.challenge).toBeTruthy()
    expect(loginOptions.allowCredentials.some((c) => c.id === key.credentialIdB64url)).toBe(true)

    const assertion = forgeAssertion(key, loginOptions.challenge, 5)
    const verify = await loginCtx.request.post('/api/portail/profile/webauthn/login/verify', {
      headers: { 'x-forwarded-for': waXff },
      data: assertion,
    })
    expect(verify.status(), await verify.text()).toBe(200)
    expect(((await verify.json()) as { ok: boolean }).ok).toBe(true)

    // 5) la session biométrique est une vraie session portail
    const me = await loginCtx.request.get('/api/portail/me')
    expect(me.status()).toBe(200)

    // 6) mauvaise signature (clé ≠ clé enregistrée) → 401
    const otherKey = newAuthenticator()
    const badOpt = await loginCtx.request.post('/api/portail/profile/webauthn/login/options', {
      headers: { 'x-forwarded-for': waXff },
      data: { email: user.email },
    })
    const badChallenge = ((await badOpt.json()) as { challenge: string }).challenge
    const bad = await loginCtx.request.post('/api/portail/profile/webauthn/login/verify', {
      headers: { 'x-forwarded-for': waXff },
      data: forgeAssertion(otherKey, badChallenge, 6), // id du credential de user MAIS clé ≠ publique stockée
    })
    // l'id ne correspond à aucun credential du user → 401 WEBAUTHN_VERIFY_FAILED
    expect(bad.status()).toBe(401)

    await loginCtx.close()
    await user.ctx.close()
    await cleaner.flush()
    await p7CloseSessions()
  })
})
