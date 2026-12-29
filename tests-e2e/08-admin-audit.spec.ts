/**
 * Phase 7.5 GAP-ADMIN-2 — 4 scénarios Playwright Audit Viewer.
 * ADMIN voit l'audit global, filtre par action, filtre les actions critiques,
 * COMMERCIAL est rejeté (403 / page accès refusé).
 */
import { test, expect } from '@playwright/test'
import { ensureAdminUser, loginAdmin, seedAuditRows } from './helpers-p75'

test.describe('GAP-ADMIN-2 Audit Viewer', () => {
  test.beforeAll(async () => {
    await ensureAdminUser()
    await seedAuditRows(55)
  })

  test('1. ADMIN voit 50+ lignes d\u2019audit des 7 derniers jours', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    const res = await admin.request.get('/api/gestion/audit?dateFrom=' + new Date(Date.now() - 7 * 86_400_000).toISOString())
    expect(res.status()).toBe(200)
    const page1 = (await res.json()) as { items: unknown[]; nextCursor: string | null }
    expect(page1.items.length).toBeGreaterThanOrEqual(50)
    // UI : la page affiche la liste
    await admin.page.goto('/gestion/audit')
    await expect(admin.page.getByTestId('audit-list')).toBeVisible({ timeout: 15000 })
    const rows = admin.page.locator('ul[data-testid="audit-list"] li')
    await expect(rows.first()).toBeVisible()
    await admin.ctx.close()
  })

  test('2. ADMIN filtre par action INVOICE_VOIDED → uniquement les void', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    const res = await admin.request.get('/api/gestion/audit?action=INVOICE_VOIDED')
    expect(res.status()).toBe(200)
    const { items } = (await res.json()) as { items: { action: string }[] }
    expect(items.length).toBeGreaterThan(0)
    expect(items.every((i) => i.action === 'INVOICE_VOIDED')).toBe(true)
    await admin.ctx.close()
  })

  test('3. ADMIN filtre critical=true → SCOPE_VIOLATION / INVOICE_VOIDED seulement', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    const res = await admin.request.get('/api/gestion/audit?critical=true')
    expect(res.status()).toBe(200)
    const { items } = (await res.json()) as { items: { action: string; critical: boolean }[] }
    expect(items.length).toBeGreaterThan(0)
    expect(items.every((i) => i.critical)).toBe(true)
    // Aligné sur CRITICAL_ACTIONS canonique (hpp-audit-viewer) — inclut les actions
    // admin Phase 7.5 (ADMIN_CREATED / resets / PASSWORD_CHANGE) présentes en DB.
    const allowed = new Set(['SCOPE_VIOLATION', 'INVOICE_VOIDED', 'LOGOUT_GLOBAL', 'PAYMENT_CANCELLED', 'STAFF_DEACTIVATED', 'FORCE_LOGOUT', 'STAFF_PASSWORD_RESET', 'ADMIN_PASSWORD_RESET', 'ADMIN_TOTP_RESET', 'ADMIN_CREATED', 'PASSWORD_CHANGE'])
    expect(items.every((i) => allowed.has(i.action))).toBe(true)
    // UI : page avec filtre critique appliqué → highlight rouge visible
    await admin.page.goto('/gestion/audit')
    await admin.page.getByTestId('audit-filters-btn').click()
    await admin.page.getByTestId('audit-filter-critical').click()
    await admin.page.getByRole('button', { name: 'Appliquer les filtres' }).click()
    await expect(admin.page.getByTestId('audit-filter-chips')).toBeVisible({ timeout: 15000 })
    await admin.ctx.close()
  })

  test('4. COMMERCIAL tente /gestion/audit → 403 (ADMIN only)', async ({ request, page }) => {
    // fixtures par défaut = session COMMERCIAL du storageState global
    expect((await request.get('/api/gestion/audit')).status()).toBe(403)
    expect((await request.get('/api/gestion/audit/export')).status()).toBe(403)
    await page.goto('/gestion/audit')
    await expect(page.getByTestId('audit-forbidden')).toBeVisible({ timeout: 15000 })
  })
})
