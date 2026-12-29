/**
 * Phase 7.5 GAP-ADMIN-3 — 5 scénarios Playwright Settings Entreprise (B-7).
 * ADMIN modifie le NIF (UI), l'API reflète la valeur, immuabilité des PDFs
 * déjà émis (hash inchangé), warning d'émission si NIF vide, isolation RBAC.
 */
import { test, expect } from '@playwright/test'
import { ensureAdminUser, loginAdmin } from './helpers-p75'

test.describe('GAP-ADMIN-3 Settings Entreprise', () => {
  test.beforeAll(async () => {
    await ensureAdminUser()
  })

  test('1. ADMIN met à jour le NIF via l\u2019UI → toast + API reflète', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    await admin.page.goto('/gestion/more/settings')
    await expect(admin.page.getByTestId('settings-section-LEGAL')).toBeVisible({ timeout: 15000 })
    const nifInput = admin.page.locator('[data-testid="settings-field-nif"] input')
    await nifInput.fill('NIF-CD-KIN-E2E-0001')
    await admin.page.getByTestId('settings-save-LEGAL').click()
    await expect(admin.page.getByText('Configuration enregistrée')).toBeVisible({ timeout: 15000 })
    // API reflète
    const res = await admin.request.get('/api/gestion/settings/nif')
    expect(res.status()).toBe(200)
    expect(((await res.json()) as { value: string }).value).toBe('NIF-CD-KIN-E2E-0001')
    await admin.ctx.close()
  })

  test('2. ADMIN émet une facture → numéro + PDF figés ; config suivante ne les touche pas', async ({ browser }) => {
    test.setTimeout(240000) // premier rendu PDF froid en dev ≈ 20-60 s (compile react-pdf)
    const admin = await loginAdmin(browser)
    // NIF renseigné avant émission (futurs PDFs reflètent)
    await admin.request.patch('/api/gestion/settings/nif', { data: { value: 'NIF-CD-KIN-E2E-0002' } })
    // création client + facture DRAFT avec lignes inline (contrat API Phase 3)
    const client = await admin.request.post('/api/gestion/clients', { data: { name: 'E2E Settings Client', status: 'ACTIVE' } })
    expect(client.ok()).toBeTruthy()
    const clientId = ((await client.json()) as { id: string }).id
    const inv = await admin.request.post('/api/gestion/invoices', {
      data: { clientId, currency: 'USD', lines: [{ description: 'Fret e2e settings', quantity: 1, unitPrice: 300 }] },
    })
    expect(inv.status()).toBe(201)
    const invoiceId = ((await inv.json()) as { invoice: { id: string } }).invoice.id
    const issue = await admin.request.post(`/api/gestion/invoices/${invoiceId}/issue`)
    expect(issue.status()).toBe(200)
    const issued = (await issue.json()) as { invoice: { number: string | null; pdfHash: string | null; pdfPath: string | null } }
    expect(issued.invoice.number).toMatch(/^FAC-\d{4}-\d{4}$/)
    // immuabilité : après update config, pdfHash/pdfPath/number inchangés
    await admin.request.patch('/api/gestion/settings/nif', { data: { value: 'NIF-CD-KIN-E2E-0003' } })
    const detail = await admin.request.get(`/api/gestion/invoices/${invoiceId}`)
    const after = (await detail.json()) as { invoice: { pdfHash: string | null; pdfPath: string | null; number: string | null } }
    expect(after.invoice.pdfHash).toBe(issued.invoice.pdfHash)
    expect(after.invoice.pdfPath).toBe(issued.invoice.pdfPath)
    expect(after.invoice.number).toBe(issued.invoice.number)
    await admin.ctx.close()
  })

  test('3. Ancienne facture → PDF inchangé (immuable)', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    const list = await admin.request.get('/api/gestion/invoices?status=ISSUED&limit=5')
    expect(list.status()).toBe(200)
    const { items } = (await list.json()) as { items: { id: string; number: string | null; pdfPath: string | null }[] }
    const first = items[0]
    expect(first).toBeTruthy()
    await admin.request.patch('/api/gestion/settings/nif', { data: { value: 'NIF-CD-KIN-E2E-0004' } })
    const again = await admin.request.get(`/api/gestion/invoices/${first.id}`)
    const j = (await again.json()) as { invoice: { pdfPath: string | null; number: string | null } }
    expect(j.invoice.pdfPath).toBe(first.pdfPath)
    expect(j.invoice.number).toBe(first.number)
    await admin.ctx.close()
  })

  test('4. ADMIN laisse NIF vide → warning affiché avant émission', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    await admin.request.patch('/api/gestion/settings/nif', { data: { value: ' ' } }) // vide → missing
    const client = await admin.request.post('/api/gestion/clients', { data: { name: 'E2E Legal Warning Client', status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id
    const inv = await admin.request.post('/api/gestion/invoices', {
      data: { clientId, currency: 'USD', lines: [{ description: 'Ligne warning', quantity: 1, unitPrice: 100 }] },
    })
    const invoiceId = ((await inv.json()) as { invoice: { id: string } }).invoice.id
    await admin.page.goto(`/gestion/invoices/${invoiceId}`)
    await expect(admin.page.getByTestId('invoice-legal-warning')).toBeVisible({ timeout: 15000 })
    // restaure un NIF propre
    await admin.request.patch('/api/gestion/settings/nif', { data: { value: 'NIF-CD-KIN-E2E-RESTORED' } })
    await admin.ctx.close()
  })

  test('5. COMMERCIAL tente /api/gestion/settings → 403', async ({ request, page }) => {
    // fixtures par défaut = session COMMERCIAL du storageState global
    expect((await request.get('/api/gestion/settings')).status()).toBe(403)
    await page.goto('/gestion/more/settings')
    await expect(page.getByTestId('settings-forbidden')).toBeVisible({ timeout: 15000 })
  })
})
