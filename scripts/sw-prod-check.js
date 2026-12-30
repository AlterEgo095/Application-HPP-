/**
 * sw-prod-check.js — contrôle lecture seule du service worker en PRODUCTION (https://hpph.net).
 * Vérifie : SW v4 actif, purge d'un cache « v3 » résidentiel (version précédente) à l'activation,
 * aucun HTML de page mis en cache après navigation, et /gestion/dashboard sans session → /login
 * (pas de cache). 8K-B1 : v4 = precache allSettled + fallback navigation → /offline.
 *
 *   node scripts/sw-prod-check.js [baseURL]
 */
const { chromium } = require('@playwright/test')
const BASE = process.argv[2] || 'https://hpph.net'
const results = []
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n}${d ? ' — ' + d : ''}`) }

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 800 }, locale: 'fr-FR' })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))

  // Simule un appareil ayant encore le cache v3 (version précédente) avec une page privée en
  // cache : le seed se fait via addInitScript (cache API disponible sans SW) AVANT la première
  // installation — c'est exactement le chemin de mise à jour réel d'un utilisateur (v3 résident →
  // install v4 → activate purge tout cache ≠ v4). Le seed ne se rejoue pas après la purge
  // (condition : absent de hpp-sw-v4).
  await ctx.addInitScript(async () => {
    try {
      if (!(await caches.has('hpp-sw-v4'))) {
        const c = await caches.open('hpp-sw-v3')
        await c.put('/gestion/dashboard', new Response('<html>ancienne page admin (v3)</html>', { headers: { 'Content-Type': 'text/html' } }))
      }
    } catch {
      // cache API indisponible (contexte sans storage) — le check restera 0 page privée
    }
  })
  await page.goto('/app', { waitUntil: 'networkidle' })
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForTimeout(1500)
  const sw = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations()
    const keys = await caches.keys()
    const swSrc = regs[0]?.active ? await (await fetch('/sw.js')).text() : ''
    return { state: regs[0]?.active?.state, version: (swSrc.match(/hpp-sw-v\d/) || [''])[0], cacheKeys: keys }
  })
  check('SW v4 actif en prod', sw.state === 'activated' && sw.version === 'hpp-sw-v4', JSON.stringify(sw))
  check('cache résidentiel « hpp-sw-v3 » purgé à l\'activation de v4', !sw.cacheKeys.includes('hpp-sw-v3'), JSON.stringify(sw.cacheKeys))

  // Navigation publique + privée sans session. NB : sous SW v4, la réponse finale (307 →
  // /login) est servie sous l'URL demandée (standard PWA offline-fallback) — on vérifie donc
  // le CONTENU : login rendu, aucun contenu admin, jamais la page v3 résiduelle.
  await page.goto('/', { waitUntil: 'networkidle' })
  const resp = await page.goto('/gestion/dashboard', { waitUntil: 'networkidle' })
  const finalUrl = page.url()
  const content = await page.content()
  check('sans session : /gestion/dashboard → login rendu (307 suivi), aucun contenu admin ni cache v3', /Espace HPP|Se connecter|Connexion/.test(content) && !/ancienne page admin|Tableau de bord|GestionNav/.test(content), `url=${finalUrl} status=${resp?.status()}`)

  const cached = await page.evaluate(async () => {
    const keys = await caches.keys(); const urls = []
    for (const k of keys) { const c = await caches.open(k); for (const r of await c.keys()) urls.push(r.url.replace(location.origin, '')) }
    return { keys, urls }
  })
  const htmlCached = cached.urls.filter((u) => !/^\/(?:offline|)$/.test(u) && !/\.(?:js|css|png|jpe?g|svg|webp|ico|woff2?|ttf|webmanifest)$/.test(u) && !u.startsWith('/_next/') && !u.startsWith('/api/portail/'))
  check('cache SW après navigation : aucune page HTML / chemin privé', htmlCached.length === 0 && !cached.urls.some((u) => /^\/(gestion|portail|login)/.test(u)), JSON.stringify(cached))
  check('0 erreur de page', errors.length === 0, errors.join(' | '))
  await browser.close()
  const failed = results.filter((r) => !r).length
  console.log(JSON.stringify({ total: results.length, passed: results.length - failed, failed }))
  process.exit(failed ? 1 : 0)
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2) })
