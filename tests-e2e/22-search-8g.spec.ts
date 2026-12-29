/**
 * Phase 8G — Specs e2e 22 : Palette de recherche globale ⌘K (lazy).
 *
 * ⌘K/Ctrl+K : listener window posé par CommandPaletteLazy (monté dans le shell
 * /gestion, ssr:false) → ouverture/fermeture toggle. Saisie : debounce 300 ms,
 * minimum 2 caractères, filtrage 100 % serveur (shouldFilter=false, RBAC §7.3).
 * IMPORTANT : la recherche COMMERCIAL est scopée au portefeuille ASSIGNÉ
 * uniquement (assignedToUserId — même prédicat que /my-clients) → le test de
 * résultat positif s'exécute en session ADMIN dédiée (portée globale, pattern
 * helpers-p75). Le client est créé via l'API COMMERCIAL (storageState).
 * Empty state : [data-testid="palette-empty"] « Aucun résultat ».
 */
import { test, expect, type Page } from '@playwright/test'
import { loginStaff, authedRequest } from './helpers'
import { ensureAdminUser, loginAdmin } from './helpers-p75'

const STAMP = Date.now()
const CLIENT_NAME = `e2e-8g-palette-${STAMP.toString(36)}`
// Terme alnum pur : aucun token FTS ni pattern LIKE ne peut matcher
const NO_HIT = `zxqnohit${STAMP.toString(36)}`

/** Ouvre la palette par Ctrl/⌘+K. La palette est lazy (ssr:false) : on attend
 *  3 s après chaque press et on ne RE-presse que si le dialog n'est vraiment
 *  pas ouvert (jamais deux press consécutifs → jamais de toggle accidentel). */
async function openPalette(page: Page) {
  for (let i = 0; i < 10; i++) {
    if (await page.getByTestId('palette-input').isVisible().catch(() => false)) return
    await page.keyboard.press('ControlOrMeta+k')
    try {
      await expect(page.getByTestId('palette-input')).toBeVisible({ timeout: 3000 })
      return
    } catch {
      /* chunk lazy pas encore monté → nouvelle tentative */
    }
  }
  throw new Error('palette ⌘K non ouverte (CommandPaletteLazy)')
}

test.describe.serial('8G Recherche globale ⌘K', () => {
  test.beforeAll(async () => {
    await ensureAdminUser()
  })

  test('1. Ctrl+K ouvre la palette lazy depuis le dashboard', async ({ page }) => {
    await loginStaff(page) // /gestion/dashboard (storageState COMMERCIAL)
    await expect(page.locator('[data-hpp-kpi-card="clientsActive"]')).toBeVisible()
    await openPalette(page)
    await expect(page.getByTestId('palette-input')).toBeVisible()
    // NB : CommandList (data-testid="command-palette") a une hauteur nulle tant
    // qu'aucun groupe n'est rendu (requête vide) → Playwright le voit "hidden".
    // La preuve d'ouverture = dialog + input ; la liste est assertée au test 2.
    await expect(page.getByRole('dialog', { name: 'Recherche globale' })).toBeVisible()
  })

  test('2. Recherche d\u2019un client existant → résultats visibles dans la palette (session ADMIN)', async ({ request, browser }) => {
    await authedRequest(request)
    // Données : client créé via API (session COMMERCIAL du storageState)
    const res = await request.post('/api/gestion/clients', {
      data: { name: CLIENT_NAME, email: `e2e-8g-palette-${STAMP}@example.com` },
    })
    expect(res.status()).toBe(200)
    const { id } = (await res.json()) as { id: string }
    expect(id).toBeTruthy()

    // Recherche en session ADMIN : portée globale (COMMERCIAL = portefeuille
    // assigné uniquement, et ce client n'est assigné à personne).
    const admin = await loginAdmin(browser)
    try {
      await admin.page.goto('/gestion/dashboard')
      await expect(admin.page.locator('[data-hpp-kpi-card="clientsActive"]')).toBeVisible()
      await openPalette(admin.page)
      await admin.page.getByTestId('palette-input').fill(CLIENT_NAME)
      // Résultat visible dans la liste de la palette (groupe Clients)
      await expect(admin.page.getByTestId('command-palette')).toContainText(CLIENT_NAME)
    } finally {
      // Cleanup : soft delete → sort de la recherche (archivedAt IS NULL)
      const del = await admin.request.delete(`/api/gestion/clients/${id}?reason=e2e-8g-cleanup`)
      expect(del.status()).toBe(200)
      await admin.ctx.close()
    }
  })

  test('3. Terme sans résultat → empty state propre, pas d\u2019erreur', async ({ page }) => {
    await loginStaff(page)
    await expect(page.locator('[data-hpp-kpi-card="clientsActive"]')).toBeVisible()
    await openPalette(page)
    await page.getByTestId('palette-input').fill(NO_HIT)
    // Empty state dédié (pas d'exception, pas de toast d'erreur)
    await expect(page.getByTestId('palette-empty')).toBeVisible()
    await expect(page.getByTestId('command-palette')).toContainText('Aucun résultat')
    // La palette reste interactive (aucun crash du composant)
    await expect(page.getByTestId('palette-input')).toBeEditable()
  })
})
