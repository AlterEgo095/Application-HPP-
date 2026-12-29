/**
 * Phase 8D-2 — Tracking users conditionnel (e2e, §1.7).
 * 3 tests : collecte avec consentement · refus navigateur + PATCH sans consent
 * · droit à l'effacement total.
 * Discipline : 1 seul login portail réel (×2 max — rate limit auth-login 5/min),
 * storageState réutilisé entre tests (pas de re-login).
 */
import { test, expect, type Browser } from '@playwright/test'
import path from 'path'

const BASE = 'http://localhost:3000'
const EMPTY_STATE = { cookies: [] as never[], origins: [] as never[] }
const CLIENT = { email: 'demo.client@hpph.net', password: 'HppDemo2026!' }
const STATE_PATH = path.join('/tmp', `hpp-e2e-8d2-state-${process.pid}.json`)

let portalRequest: Awaited<ReturnType<Browser['newContext']>>['request'] | null = null

async function portalContext(browser: Browser) {
  return browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE, viewport: { width: 390, height: 844 } })
}

test.describe.serial('8D-2 tracking users', () => {
  test('T1 — consentement → collecte device/analytics + géoloc navigateur', async ({ browser }) => {
    const ctx = await portalContext(browser)
    // Login portail (CLIENT)
    const login = await ctx.request.post('/api/auth/portail/login', { data: CLIENT })
    expect(login.ok()).toBeTruthy()
    portalRequest = ctx.request
    await ctx.storageState({ path: STATE_PATH })

    // Consentement explicite : DEVICE_INFO + GEOLOCATION + ANALYTICS (jamais pré-coché)
    for (const t of ['DEVICE_INFO', 'GEOLOCATION', 'ANALYTICS']) {
      const r = await ctx.request.post(`/api/portail/profile/consent/${t}`)
      expect(r.ok()).toBeTruthy()
    }

    // Re-login → le hook fire-and-forget collecte device + analytics (si consenti)
    const login2 = await ctx.request.post('/api/auth/portail/login', { data: CLIENT })
    expect(login2.ok()).toBeTruthy()
    await new Promise((r) => setTimeout(r, 900)) // fire-and-forget tracking

    // Device info collectée (parseur UA in-house — Chromium Playwright → desktop)
    const data = await ctx.request.get('/api/portail/profile/data')
    expect(data.ok()).toBeTruthy()
    const d = (await data.json()) as {
      device: { model: string; os: string } | null
      analytics: { sessionCount: number }
      location: { lat: number } | null
    }
    expect(d.device).not.toBeNull()
    expect(d.analytics.sessionCount).toBeGreaterThanOrEqual(1)

    // Géoloc : permission navigateur accordée + hook /portail/home (1 fois/session)
    const geoCtx = await browser.newContext({ baseURL: BASE, storageState: STATE_PATH, viewport: { width: 390, height: 844 } })
    await geoCtx.grantPermissions(['geolocation'], { origin: BASE })
    await geoCtx.setGeolocation({ latitude: -4.324, longitude: 15.302 })
    const page = await geoCtx.newPage()
    await page.goto('/portail/home')
    await page.waitForTimeout(2500) // hook : consent check + getCurrentPosition + POST
    const data2 = await geoCtx.request.get('/api/portail/profile/data')
    const d2 = (await data2.json()) as typeof d
    expect(d2.location).not.toBeNull()
    expect(Math.abs((d2.location as { lat: number }).lat + 4.324)).toBeLessThan(0.01)
    // UI : section Données collectées visible sur le profil
    const prof = await geoCtx.newPage()
    await prof.goto('/portail/profile')
    await expect(prof.getByTestId('collected-data-section')).toBeVisible()
    await expect(prof.getByTestId('collected-device')).toBeVisible()
    await geoCtx.close()
    await ctx.close()
  })

  test('T2 — sans consentement : aucune collecte + PATCH WhatsApp 403', async ({ browser }) => {
    test.skip(!portalRequest, 'T1 requis (contexte portail)')
    // Session CLIENT persistée par T1 (storageState) — pas de re-login (rate limit)
    const ctx = await browser.newContext({ baseURL: BASE, storageState: STATE_PATH, viewport: { width: 390, height: 844 } })
    // Révocation GEOLOCATION (T1 l'a accordé) → purge immédiate de la position
    const rev = await ctx.request.delete('/api/portail/profile/consent/GEOLOCATION')
    expect(rev.ok()).toBeTruthy()
    await new Promise((r) => setTimeout(r, 600))
    const data = await ctx.request.get('/api/portail/profile/data')
    const d = (await data.json()) as { location: { lat: number } | null; whatsapp: string | null; consents: Record<string, boolean> }
    expect(d.location).toBeNull() // purgée par la révocation
    expect(d.consents.GEOLOCATION).toBe(false)
    // PATCH WhatsApp sans consentement → 403 CONSENT_REQUIRED
    const wa = await ctx.request.patch('/api/portail/profile/data', { data: { whatsappNumber: '+243990000111' } })
    expect(wa.status()).toBe(403)
    // POST location sans consentement → 403
    const loc = await ctx.request.post('/api/portail/profile/location', { data: { lat: 1, lng: 2, accuracy: 5 } })
    expect(loc.status()).toBe(403)
    await ctx.close()
  })

  test('T3 — Effacer mes données : purge totale + consentements révoqués + redirect consent', async ({ browser }) => {
    test.skip(!portalRequest, 'T1 requis (contexte portail)')
    // Session CLIENT persistée par T1 (storageState) — PAS de re-login ici :
    // le bucket auth-login (5/min/IP) est partagé par toute la suite (INC-8G-4).
    const ctx = await browser.newContext({ baseURL: BASE, storageState: STATE_PATH, viewport: { width: 390, height: 844 } })
    const before = await ctx.request.get('/api/portail/profile/data')
    const db4 = (await before.json()) as { device: unknown; consents: Record<string, boolean> }
    expect(db4.consents.DEVICE_INFO).toBe(true)

    // DELETE /data → purge + révocation des 4 finalités
    const del = await ctx.request.delete('/api/portail/profile/data')
    expect(del.ok()).toBeTruthy()
    const body = (await del.json()) as { redirect: string }
    expect(body.redirect).toBe('/portail/profile/consent')

    const after = await ctx.request.get('/api/portail/profile/data')
    const da = (await after.json()) as { device: unknown; location: unknown; whatsapp: unknown; analytics: { sessionCount: number }; consents: Record<string, boolean> }
    expect(da.device).toBeNull()
    expect(da.location).toBeNull()
    expect(da.whatsapp).toBeNull()
    expect(da.analytics.sessionCount).toBe(0)
    for (const k of ['DEVICE_INFO', 'GEOLOCATION', 'WHATSAPP', 'ANALYTICS']) {
      expect(da.consents[k]).toBe(false)
    }
    // UI : après wipe depuis le profil → redirect vers la page consentements
    const page = await ctx.newPage()
    await page.goto('/portail/profile/consent')
    await expect(page.locator('h1, [role="heading"]').first()).toContainText(/onsentement/i)
    await ctx.close()
  })
})
