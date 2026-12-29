/**
 * Scénario 1 — Golden path client (§9.2) :
 * QuoteRequest (formulaire public) → visible pipeline → TRIAGED → conversion
 * → Client créé → visible /gestion/clients (recherche).
 */
import { test, expect } from '@playwright/test'
import { loginStaff, authedRequest } from './helpers'

test.describe('Golden path client', () => {
  const EMAIL = `golden-path-${Date.now()}@example.com`
  const NAME = `Golden Path Client`
  let reference = ''
  let requestId = ''

  test('1.1 soumission demande publique (formulaire → API)', async ({ request }) => {
    const res = await fetch('http://localhost:3000/api/public/quote-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: NAME,
        contact: '+243990000777',
        email: EMAIL,
        service: 'FRET_MARITIME',
        origin: 'Shanghai',
        destination: 'Kinshasa',
        message: 'Golden path e2e',
        consent: true,
      }),
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.reference).toMatch(/^HPP-\d{4}-\d{4}$/)
    reference = body.reference
  })

  test('1.2 la demande est visible dans le pipeline (DOM data-hpp)', async ({ page }) => {
    await loginStaff(page)
    await page.goto('/gestion/pipeline')
    await page.waitForSelector('[data-hpp-pipeline-board]', { timeout: 20000 })
    const refEl = page.locator(`[data-hpp-pipeline-card]:has-text("${reference}") [data-hpp-pipeline-ref]`)
    await expect(refEl).toBeVisible()
    await expect(page.locator('[data-hpp-pipeline-column="NEW"]')).toBeVisible()
  })

  test('1.3 TRIAGED puis conversion → client visible dans /gestion/clients', async ({ page, request }) => {
    await loginStaff(page)
    await authedRequest(request)
    // Trouve l'id par référence (même flux que le swipe UI → PATCH)
    const list = await request.get('/api/gestion/pipeline?status=NEW').then(async (r) => r.json())
    const col = list.columns.find((c: { status: string }) => c.status === 'NEW')
    const item = col.items.find((i: { reference: string }) => i.reference === reference)
    expect(item).toBeTruthy()
    requestId = item.id

    const triage = await request.patch(`/api/gestion/pipeline/${requestId}`, { data: { from: 'NEW', to: 'TRIAGED' } })
    expect(triage.status()).toBe(200)

    const conv = await request.post(`/api/gestion/pipeline/${requestId}/convert`, { data: { mode: 'create', reason: 'aucun match' } })
    const convBody = await conv.json()
    expect(conv.ok()).toBe(true)
    expect(convBody.clientId).toBeTruthy()

    // Le client est visible dans /gestion/clients après recherche
    await page.goto('/gestion/clients')
    await page.waitForSelector('[data-hpp-clients-list]')
    await page.locator('input[aria-label="Rechercher un client"]').fill(NAME)
    await page.waitForTimeout(1200)
    await expect(page.locator('[data-hpp-clients-list]')).toContainText(NAME, { timeout: 15000 })
    await expect(page.locator('[data-hpp-client-row]').first()).toBeVisible()
  })
})
