/**
 * Phase 7.5 GAP-ADMIN-5 — 2 scénarios Playwright System Health (bonus).
 * ADMIN voit santé + intégrations + queues, et lance le cron quotidien depuis l'UI.
 */
import { test, expect } from '@playwright/test'
import { ensureAdminUser, loginAdmin } from './helpers-p75'

test.describe('GAP-ADMIN-5 System Health', () => {
  test.beforeAll(async () => {
    await ensureAdminUser()
  })

  test('1. ADMIN voit santé + intégrations + queues', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    await admin.page.goto('/gestion/more/system')
    await expect(admin.page.getByTestId('system-health')).toBeVisible({ timeout: 15000 })
    await expect(admin.page.getByTestId('system-db')).toContainText('OK')
    await expect(admin.page.getByTestId('system-integrations')).toBeVisible()
    await expect(admin.page.getByTestId('system-queues')).toBeVisible()
    await expect(admin.page.getByTestId('system-actions')).toBeVisible()
    // API directe
    const h = await admin.request.get('/api/gestion/system/health')
    expect(h.status()).toBe(200)
    const health = (await h.json()) as { db: { ok: boolean }; integrations: Record<string, string> }
    expect(health.db.ok).toBe(true)
    expect(Object.keys(health.integrations)).toEqual(['sentry', 'smtp', 'push', 'r2'])
    await admin.ctx.close()
  })

  test('2. ADMIN clique "Forcer le cron quotidien" → succès', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    await admin.page.goto('/gestion/more/system')
    await expect(admin.page.getByTestId('system-actions')).toBeVisible({ timeout: 15000 })
    await admin.page.getByTestId('system-run-cron').click()
    await expect(admin.page.getByText('Cron quotidien exécuté')).toBeVisible({ timeout: 20000 })
    // last_cron renseigné après exécution
    await expect(admin.page.getByTestId('system-last-cron')).not.toContainText('Jamais exécuté')
    await admin.ctx.close()
  })
})
