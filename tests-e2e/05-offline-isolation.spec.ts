/**
 * Scénarios 11-12 — Offline (lecture seule) + Isolation RBAC (§9.2).
 */
import { test, expect } from '@playwright/test'
import { loginStaff } from './helpers'

const STAMP = Date.now()

test.describe('Offline + isolation', () => {
  test('11.1 offline : banner + liste conservée + lecture seule', async ({ page, context }) => {
    await loginStaff(page)
    await page.goto('/gestion/clients')
    await page.waitForSelector('[data-hpp-clients-list]')
    // Warm le cache IndexedDB (le loader l'écrit à chaque chargement réussi)
    await page.waitForTimeout(1000)
    // Coupure réseau sans rechargement (l'utilisateur reste sur la page)
    await context.setOffline(true)
    await page.waitForTimeout(1500)
    // Le banner offline du layout doit apparaître
    await expect(page.locator('text=Hors ligne — lecture seule')).toBeVisible({ timeout: 10000 })
    // La liste reste affichée (données déjà rendues, lecture seule)
    await expect(page.locator('[data-hpp-clients-list]')).toBeVisible()
    // Pas de rechargement possible → on reste sur le DOM existant (pas de crash)
    await context.setOffline(false)
  })

  test('12.1 isolation : CLIENT ne peut ni GET gestion (401/403) ni PATCH pipeline (403)', async ({ browser }) => {
    // Contexte neuf sans storageState staff — login portail CLIENT via API (déterministe).
    // IMPORTANT : override explicite du storageState projet (sinon cookies gestion hérités).
    const EMPTY_STATE = { cookies: [] as never[], origins: [] as never[] }
    const ctx = await browser.newContext({ baseURL: 'http://localhost:3000', viewport: { width: 390, height: 844 }, storageState: EMPTY_STATE })
    const login = await ctx.request.post('/api/auth/portail/login', {
      data: { email: 'demo.client@hpph.net', password: 'HppDemo2026!' },
    })
    // 200 = session CLIENT active (→ 403 attendu sur gestion) ; 429 = rate limit login (→ 401 anonyme).
    expect([200, 429]).toContain(login.status())
    // Le middleware donne 403 (identifié mais mauvais scope), 401 si anonyme.
    const g = await ctx.request.get('/api/gestion/clients')
    expect([401, 403]).toContain(g.status())
    const p = await ctx.request.patch('/api/gestion/pipeline/whatever', { data: { from: 'NEW', to: 'TRIAGED' } })
    expect([401, 403]).toContain(p.status())
    // Anonyme → 401/403
    const anonCtx = await browser.newContext({ baseURL: 'http://localhost:3000', storageState: EMPTY_STATE })
    const anon = await anonCtx.request.get('/api/gestion/clients')
    expect([401, 403]).toContain(anon.status())
    await anonCtx.close()
    await ctx.close()
  })
})
