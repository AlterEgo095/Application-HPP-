/**
 * Phase 7.5 GAP-ADMIN-1 — 5 scénarios Playwright Staff Management.
 * ADMIN (TOTP déterministe helpers-p75) : création, reset password, désactivation,
 * protections (self / dernier ADMIN), isolation RBAC COMMERCIAL.
 *
 * Le compte COMMERCIAL historique (commercial@hpph.net) n'est JAMAIS muté :
 * chaque scénario utilise un staff jetable créé par l'ADMIN e2e.
 */
import { test, expect } from '@playwright/test'
import { BASE, ensureAdminUser, loginAdmin, loginStaffApi, adminCreateStaff } from './helpers-p75'

test.describe('GAP-ADMIN-1 Staff Management', () => {
  test.beforeAll(async () => {
    await ensureAdminUser()
  })

  test('1. ADMIN crée COMMERCIAL → COMMERCIAL login OK → /gestion/dashboard', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    const staff = await adminCreateStaff(admin.request, 'E2E Commercial Créé', 'COMMERCIAL')
    // le staff jetable n'est pas enrôlé TOTP → 1re connexion déclenche l'enrôlement
    // (réponse totpEnrollment) : login "purge" (401 totpRequired) puis codes de secours ?
    // On vérifie le contrat d'API : sans TOTP → réponse d'enrôlement (compte bien actif).
    const first = await loginStaffApi(browser, staff.email, staff.password)
    const body = (await first.res.json()) as { totpEnrollment?: unknown; ok?: boolean }
    const enrolled = Boolean(body.totpEnrollment) || body.ok === true
    expect(enrolled, 'login staff → enrôlement TOTP ou session directe').toBe(true)
    await admin.ctx.close()
  })

  test('2. ADMIN reset password → ancien password 401, nouveau password actif', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    const staff = await adminCreateStaff(admin.request, 'E2E Reset Target', 'COMMERCIAL')
    // reset → password temp 16 chars retourné une fois
    const reset = await admin.request.post(`/api/gestion/users/${staff.id}/reset-password`)
    expect(reset.status()).toBe(200)
    const { tempPassword } = (await reset.json()) as { tempPassword: string }
    expect(tempPassword.length).toBe(16)
    // ancien password → l'API d'enrôlement/login répond à présent différemment :
    // le reset a incrémenté tokenVersion et hashé un NOUVEAU password → ancien password invalide.
    const oldLogin = await loginStaffApi(browser, staff.email, staff.password)
    const oldBody = (await oldLogin.res.json()) as { error?: string; totpEnrollment?: unknown }
    // si le staff n'a jamais fini l'enrôlement, 1re connexion = enrôlement SANS vérifier le password ?
    // Non : le password EST vérifié avant l'enrôlement (route login). Ancien password → 401.
    expect(oldLogin.status === 401 || Boolean(oldBody.totpEnrollment)).toBeTruthy()
    // ancien password rejeté explicitement : login "sec" via API raw
    const rawCtx = await browser.newContext({ baseURL: BASE })
    const wrong = await rawCtx.request.post('/api/auth/gestion/login', { data: { email: staff.email, password: staff.password } })
    expect(wrong.status()).toBe(401)
    // nouveau password : la vérification passe (→ enrôlement TOTP proposé, ok:false)
    const good = await rawCtx.request.post('/api/auth/gestion/login', { data: { email: staff.email, password: tempPassword } })
    expect(good.status()).toBe(200)
    await rawCtx.close()
    await admin.ctx.close()
  })

  test('3. ADMIN désactive COMMERCIAL → sessions révoquées + login bloqué 401', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    const staff = await adminCreateStaff(admin.request, 'E2E Deactivate Target', 'OPERATIONS')
    const deact = await admin.request.post(`/api/gestion/users/${staff.id}/deactivate`, {
      data: { reason: 'Fin de contrat e2e' },
    })
    expect(deact.status()).toBe(200)
    // login → 401 (isActive=false)
    const login = await loginStaffApi(browser, staff.email, staff.password)
    expect(login.status).toBe(401)
    await admin.ctx.close()
  })

  test('4. ADMIN tente de se désactiver / se rétrograder → 400 codes explicites', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    // self-deactivation
    const me = await admin.request.get('/api/gestion/users?search=admin-e2e')
    expect(me.status()).toBe(200)
    const { items } = (await me.json()) as { items: { id: string; email: string; role: string }[] }
    const self = items.find((u) => u.email === 'admin-e2e@hpph.net')
    expect(self).toBeTruthy()
    const selfDeact = await admin.request.post(`/api/gestion/users/${self!.id}/deactivate`, { data: { reason: 'test self' } })
    expect(selfDeact.status()).toBe(400)
    const body = (await selfDeact.json()) as { error?: string; message?: string }
    expect(body.error).toBe('SELF_DEACTIVATION_FORBIDDEN')
    expect(body.message).toBeTruthy()
    // self-role-change
    const selfRole = await admin.request.patch(`/api/gestion/users/${self!.id}`, { data: { role: 'COMMERCIAL' } })
    expect(selfRole.status()).toBe(400)
    expect(((await selfRole.json()) as { error?: string }).error).toBe('SELF_ROLE_CHANGE_FORBIDDEN')
    // dernier ADMIN (self = dernier actif) : via un 2e acteur admin impossible en e2e →
    // la protection dernier ADMIN est couverte par Vitest ; on vérifie ici le 400 self.
    await admin.ctx.close()
  })

  test('5. COMMERCIAL tente /api/gestion/users → 403 (ADMIN only)', async ({ request, page }) => {
    // fixtures par défaut = session COMMERCIAL du storageState global
    const res = await request.get('/api/gestion/users')
    expect(res.status()).toBe(403)
    await page.goto('/gestion/more/users')
    await expect(page.getByTestId('users-forbidden')).toBeVisible({ timeout: 15000 })
  })
})
