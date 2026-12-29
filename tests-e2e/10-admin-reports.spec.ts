/**
 * Phase 7.5 GAP-ADMIN-4 — 3 scénarios Playwright Reports & Analytics.
 * ADMIN voit les 4 rapports (seed données réelles), change de période →
 * graphiques mis à jour, export CSV téléchargé avec les bonnes données.
 */
import { readFileSync } from 'fs'
import { test, expect } from '@playwright/test'
import { ensureAdminUser, loginAdmin, seedReportData } from './helpers-p75'

test.describe('GAP-ADMIN-4 Reports & Analytics', () => {
  test.beforeAll(async () => {
    await ensureAdminUser()
    await seedReportData()
  })

  test('1. ADMIN voit 4 rapports avec données réelles', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    await admin.page.goto('/gestion/reports')
    await expect(admin.page.getByTestId('reports-revenue')).toBeVisible({ timeout: 20000 })
    await expect(admin.page.getByTestId('reports-top-clients')).toBeVisible()
    await expect(admin.page.getByTestId('reports-shipments')).toBeVisible()
    await expect(admin.page.getByTestId('reports-payment-methods')).toBeVisible()
    // graphique rendu (surface Recharts) — les barres zéro-mois sont des <g> vides "hidden"
    await expect(admin.page.getByTestId('reports-revenue-chart').locator('.recharts-surface')).toBeVisible({ timeout: 15000 })
    // API directe : montants > 0
    const rev = await admin.request.get('/api/gestion/reports/revenue?period=12m')
    expect(rev.status()).toBe(200)
    const revJson = (await rev.json()) as { total: number }
    expect(revJson.total).toBeGreaterThan(0)
    await admin.ctx.close()
  })

  test('2. ADMIN change de période → graphiques mis à jour', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    await admin.page.goto('/gestion/reports')
    await expect(admin.page.getByTestId('reports-revenue')).toBeVisible({ timeout: 20000 })
    // passe à 3 mois → nombre de barres = 3
    await admin.page.getByTestId('reports-period-btn').click()
    await expect(admin.page.getByTestId('reports-period-sheet')).toBeVisible()
    await admin.page.getByRole('button', { name: '3 mois' }).click()
    await expect(admin.page.locator('[data-testid="reports-revenue-chart"] .recharts-bar-rectangle')).toHaveCount(3, { timeout: 15000 })
    // API : 3 points
    const rev = await admin.request.get('/api/gestion/reports/revenue?period=3m')
    const { months } = (await rev.json()) as { months: unknown[] }
    expect(months.length).toBe(3)
    await admin.ctx.close()
  })

  test('3. ADMIN export CSV → téléchargé avec bonnes données', async ({ browser }) => {
    test.setTimeout(120000)
    const admin = await loginAdmin(browser)
    // UN SEUL export (rate limit gestion-export = 1/min) : bouton UI → contenu vérifié
    const downloadPromise = admin.page.waitForEvent('download', { timeout: 30000 })
    await admin.page.goto('/gestion/reports')
    await expect(admin.page.getByTestId('reports-revenue')).toBeVisible({ timeout: 20000 })
    await admin.page.getByTestId('reports-export-btn').click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^report-revenue-.*\.csv$/)
    const path = await download.path()
    const content = readFileSync(path!, 'utf-8')
    expect(content).toContain('month,revenue,payments')
    const lines = content.trim().split('\n')
    expect(lines.length).toBe(13) // header + 12 mois
    await admin.ctx.close()
  })
})
