/**
 * Scénarios 3-6 — Fiche 360° (10 onglets), Notes, Tags, FollowUps (§9.2).
 */
import { test, expect } from '@playwright/test'
import { loginStaff, authedRequest } from './helpers'

const STAMP = Date.now()
const NAME = `Fiche360 ${STAMP}`
const EMAIL = `fiche360-${STAMP}@example.com`

test.describe.serial('Fiche 360° + notes + tags + followups', () => {
  let clientId = ''

  test('3.0 préparation client via API', async ({ request }) => {
    await authedRequest(request)
    const res = await request.post('/api/gestion/clients', { data: { name: NAME, email: EMAIL, phone: `+24399${STAMP % 100000000}` } })
    expect(res.status()).toBe(200)
    const body = await res.json()
    clientId = body.id
    expect(clientId).toBeTruthy()
  })

  test('3.1 les 10 onglets sont accessibles, Timeline contient des événements', async ({ page }) => {
    await loginStaff(page)
    await page.goto(`/gestion/clients/${clientId}`)
    await page.waitForSelector('[data-hpp-client-fiche]')
    for (const tab of ['Timeline', 'Notes', 'Suivi', 'Demandes', 'Devis', 'Commandes', 'Expéditions', 'Documents', 'Paiements', 'Réclamations']) {
      await expect(page.getByRole('tab', { name: new RegExp(tab) })).toBeVisible()
    }
    await page.getByRole('tab', { name: /Timeline/ }).click()
    await expect(page.locator('[data-hpp-timeline-event]').first()).toBeVisible()
  })

  test('4.1 créer une note → visible onglet Notes + badge épinglée', async ({ page }) => {
    await loginStaff(page)
    await page.goto(`/gestion/clients/${clientId}`)
    await page.getByRole('tab', { name: /Notes/ }).click()
    await page.getByRole('button', { name: '+ Nouvelle note' }).click()
    await page.locator('textarea').fill('Note e2e : client très réactif.')
    await page.locator('input[type="checkbox"]').first().check() // épingler
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await page.waitForTimeout(1500)
    await expect(page.locator('[data-hpp-note-content]').first()).toContainText('Note e2e')
    await expect(page.locator('[data-hpp-note-card] [aria-label="Épinglée"]').first()).toBeVisible()
  })

  test('5.1 créer un tag → badge visible sur la fiche', async ({ page }) => {
    await loginStaff(page)
    await page.goto(`/gestion/clients/${clientId}`)
    await page.waitForSelector('[data-hpp-client-fiche]')
    await page.getByLabel('Ajouter un tag').click()
    await page.locator('[data-hpp-tag-picker]').getByRole('button', { name: /VIP/ }).first().click()
    await page.waitForTimeout(1200)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    await expect(page.locator('[data-hpp-tag-badge="VIP"]').first()).toBeVisible()
  })

  test('6.1 créer une tâche → visible onglet Suivi ; marquer faite → disparaît du retard', async ({ page, request }) => {
    await loginStaff(page)
    await authedRequest(request)
    await page.goto(`/gestion/clients/${clientId}`)
    await page.getByRole('tab', { name: /Suivi/ }).click()
    await page.getByRole('button', { name: '+ Nouvelle tâche' }).click()
    await page.locator('input[maxlength="100"]').fill('Relancer devis e2e')
    // Sélectionne explicitement un assigné (boutons radio staff dans la feuille)
    await page.waitForTimeout(800)
    const assigneeBtn = page.locator('button:has-text("Commercial HPP")').last()
    if (await assigneeBtn.count()) await assigneeBtn.click()
    await page.getByRole('button', { name: 'Créer', exact: true }).click()
    await page.waitForTimeout(2000)
    await expect(page.locator('[data-hpp-followup-title]').first()).toContainText('Relancer devis e2e')

    // Marquer fait via checkbox (framer-motion drag → clic forcé)
    const cb = page.locator('[data-hpp-followup-card] input[type="checkbox"]').first()
    await cb.waitFor({ state: 'visible', timeout: 15000 })
    await cb.click({ force: true })
    await page.waitForTimeout(2000)

    // La tâche n'est plus PENDING (API check)
    const fus = await request.get(`/api/gestion/clients/${clientId}/followups`).then(async (r) => r.json())
    const pending = fus.items.filter((f: { status: string }) => f.status === 'PENDING')
    expect(pending).toHaveLength(0)
  })
})
