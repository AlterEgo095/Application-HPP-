/**
 * sw-rsc-cache-experiment.js — expérience avant/après : un payload RSC (navigation client
 * Next.js, en-tête `RSC: 1`) d'une page privée peut-il être resservi depuis le cache du
 * service worker APRÈS déconnexion ?
 *
 *   node scripts/sw-rsc-cache-experiment.js <baseURL> <staffCookieValue>
 * Affiche : entrées de cache après visite, puis statut/corps de la requête RSC après logout.
 */
const { chromium } = require('@playwright/test')

const [BASE, COOKIE] = process.argv.slice(2)
if (!BASE || !COOKIE) { console.error('usage: sw-rsc-cache-experiment.js <baseURL> <hpp_gestion_session>'); process.exit(2) }

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 800 } })
  await ctx.addCookies([{ name: 'hpp_gestion_session', value: COOKIE, url: BASE }])
  const page = await ctx.newPage()
  await page.goto('/app', { waitUntil: 'networkidle' })
  await page.evaluate(() => navigator.serviceWorker.register('/sw.js'))
  await page.evaluate(() => navigator.serviceWorker.ready)
  const version = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations()
    return regs.length
  })
  await page.goto('/gestion/dashboard', { waitUntil: 'networkidle' })
  // Navigation client (RSC) vers une page privée, comme le fait le routeur Next
  const rsc1 = await page.evaluate(async () => {
    const r = await fetch('/gestion/clients', { headers: { RSC: '1', 'Next-Router-Prefetch': '1' }, redirect: 'manual' })
    return { status: r.status, type: r.type, len: (await r.text()).length }
  })
  await page.waitForTimeout(800)
  const cachedBefore = await page.evaluate(async () => {
    const keys = await caches.keys(); const urls = []
    for (const k of keys) { const c = await caches.open(k); for (const rq of await c.keys()) urls.push(k + ' ' + rq.url) }
    return urls
  })
  const privateBefore = cachedBefore.filter((u) => /\/(gestion|portail)\//.test(u))
  // Déconnexion (POST via la page → traverse le SW)
  const logout = await page.evaluate(async () => (await fetch('/api/auth/gestion/logout', { method: 'POST' })).status)
  await page.waitForTimeout(800)
  const cachedAfterLogout = await page.evaluate(async () => caches.keys())
  // Requête RSC « navigation client » après déconnexion : serveur (307) ou cache SW (200) ?
  const rsc2 = await page.evaluate(async () => {
    const r = await fetch('/gestion/clients', { headers: { RSC: '1', 'Next-Router-Prefetch': '1' }, redirect: 'manual' })
    const t = await r.text()
    return { status: r.status, type: r.type, len: t.length, hasStaffMarker: /GestionNav|Tableau de bord|bottom-nav|gestion/.test(t) }
  })
  console.log(JSON.stringify({ registrations: version, rscWhileLoggedIn: rsc1, privateCacheEntriesAfterVisit: privateBefore, logoutStatus: logout, cacheKeysAfterLogout: cachedAfterLogout, rscAfterLogout: rsc2 }, null, 2))
  await browser.close()
})().catch((e) => { console.error('EXPERIMENT ERROR', e); process.exit(2) })
