/**
 * verify-8k-b1.js — vérification PWA Batch 1 (P0-1 + P0-2) contre un serveur HPP.
 *
 *   node scripts/verify-8k-b1.js [baseURL] [outDir]
 *   ex. local : node scripts/verify-8k-b1.js http://localhost:3002 /tmp/render
 *   ex. prod  : node scripts/verify-8k-b1.js https://hpph.net /tmp/render-prod
 *
 * Points vérifiés (preuves : JSON stdout + captures PNG dans outDir) :
 *   1. SW enregistré (registrations ≥ 1) sur /, /login, /gestion/dashboard (307), /portail/home (307)
 *   2. /offline → 200, contenu « Vous êtes hors ligne » (capture)
 *   3. SW v4 activé, shell précaché (/, /offline, manifest, icônes) — precache allSettled
 *   4. Cache Storage : AUCUNE page privée (/gestion, /portail, /api/gestion) — uniquement shell + assets
 *   5. Mode avion : navigation /gestion/dashboard → page /offline servie du cache (capture)
 *   6. Retour en ligne : navigation /gestion/dashboard → 307 → /login à nouveau
 *   7. Logout (POST /api/auth/gestion/logout via SW) : caches purgés puis shell public re-précaché,
 *      aucune donnée privée résiduelle
 */
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')

const BASE = process.argv[2] || 'http://localhost:3002'
const OUT = process.argv[3] || '/tmp/render'
fs.mkdirSync(OUT, { recursive: true })

const results = []
const check = (n, ok, d = '') => {
  results.push({ n, ok, d })
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${n}${d ? ' — ' + d : ''}`)
}

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
  const page = await ctx.newPage()
  const consoleErrors = []
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)) })
  page.on('pageerror', (e) => consoleErrors.push(String(e).slice(0, 200)))

  const dumpCaches = () => page.evaluate(async () => {
    const keys = await caches.keys()
    const urls = []
    for (const k of keys) {
      const c = await caches.open(k)
      for (const r of await c.keys()) urls.push(r.url.replace(location.origin, ''))
    }
    return { keys, urls }
  })

  // --- 1. Enregistrement SW sur 4 routes ---
  const routes = ['/', '/login', '/gestion/dashboard', '/portail/home']
  const regByRoute = {}
  for (const r of routes) {
    const resp = await page.goto(r, { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    regByRoute[r] = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)
    check(`registrations ≥ 1 sur ${r} (HTTP ${resp?.status()})`, regByRoute[r] >= 1, `regs=${regByRoute[r]}`)
  }

  // --- 2. /offline 200 + contenu ---
  const respOffline = await page.goto('/offline', { waitUntil: 'networkidle' })
  const offlineHtml = await page.content()
  check('/offline répond 200', respOffline?.status() === 200, `status=${respOffline?.status()}`)
  check('/offline affiche le shell HPP hors ligne', /Vous êtes hors ligne/.test(offlineHtml))
  await page.screenshot({ path: path.join(OUT, 'b1-offline-200.png'), fullPage: false })

  // --- 3. SW v4 actif + shell précaché ---
  const sw = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations()
    const swSrc = regs[0]?.active ? await (await fetch('/sw.js')).text() : ''
    return {
      state: regs[0]?.active?.state || 'none',
      version: (swSrc.match(/hpp-sw-v\d/) || [''])[0],
    }
  })
  check('SW v4 activé', sw.state === 'activated' && sw.version === 'hpp-sw-v4', JSON.stringify(sw))
  const afterNav = await dumpCaches()
  const shellEntries = ['/offline', '/manifest.webmanifest', '/hpp-icon-192.png', '/hpp-icon-512.png']
    .filter((u) => afterNav.urls.some((x) => x === u || x.startsWith(u)))
  check('shell précaché (allSettled) : 4 entrées /offline + manifest + 2 icônes (v4 : sans /, network-first)', shellEntries.length === 4, JSON.stringify({ keys: afterNav.keys, shell: shellEntries }))

  // --- 4. Aucune page privée en cache ---
  const privates = afterNav.urls.filter((u) => /^\/(gestion|portail|api\/gestion|api\/portail)/.test(u))
  const htmlPages = afterNav.urls.filter((u) => !/^\/(?:offline|)$/.test(u) && !/\.(?:js|css|png|jpe?g|svg|webp|ico|woff2?|ttf|webmanifest)$/.test(u) && !u.startsWith('/_next/'))
  check('0 page privée en cache', privates.length === 0, JSON.stringify(privates))
  check('aucun HTML hors shell (/ + /offline uniquement)', htmlPages.every((u) => u === '/' || u === '/offline'), JSON.stringify(htmlPages))

  // --- 5. Mode avion → /offline servi du cache ---
  const readHtml = async () => {
    for (let i = 0; i < 5; i++) {
      try { return await page.content() } catch { await page.waitForTimeout(400) }
    }
    return ''
  }
  await ctx.setOffline(true)
  await page.goto('/gestion/dashboard', { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(600)
  const offlineServed = await readHtml()
  check('mode avion : /gestion/dashboard → shell /offline servi', /Vous êtes hors ligne/.test(offlineServed))
  await page.screenshot({ path: path.join(OUT, 'b1-avion-gestion-offline.png') })
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(600)
  const homeOffline = await readHtml()
  check('mode avion : / → shell /offline servi', /Vous êtes hors ligne/.test(homeOffline))

  // --- 6. Retour en ligne → le serveur réapplique 307 → contenu login (l'URL reste
  // /gestion/dashboard : le SW sert la réponse finale sous l'URL demandée, standard PWA) ---
  await ctx.setOffline(false)
  const backResp = await page.goto('/gestion/dashboard', { waitUntil: 'networkidle', timeout: 20000 })
  const backHtml = await page.content()
  const isLoginContent = /Espace HPP|Se connecter|Connexion/.test(backHtml)
  const isNotDashboard = !/Tableau de bord|GestionNav|sidebar/.test(backHtml)
  check('retour en ligne : /gestion/dashboard → contenu login (307 serveur réappliqué, 0 contenu admin)', isLoginContent && isNotDashboard && (backResp?.status() === 200 || backResp?.status() === 307), `status=${backResp?.status()} loginContent=${isLoginContent}`)

  // --- 7. Logout → purge + re-précache shell public ---
  // Marqueur privé volontaire dans le cache courant, puis logout via le SW (interception).
  await page.evaluate(async () => {
    const keys = await caches.keys()
    const c = await caches.open(keys[0] || 'hpp-sw-v4')
    await c.put('/gestion/leak-test', new Response('<html>donnée privée simulée</html>', { headers: { 'Content-Type': 'text/html' } }))
    await fetch('/api/auth/gestion/logout', { method: 'POST', credentials: 'include' }).catch(() => {})
  })
  await page.waitForTimeout(2500)
  const afterLogout = await dumpCaches()
  const leak = afterLogout.urls.filter((u) => /^\/(gestion|portail|api\/gestion)/.test(u))
  check('logout : 0 donnée privée résiduelle (purge + re-précache)', leak.length === 0, JSON.stringify(leak))
  check('logout : /offline à nouveau précaché (shell public)', afterLogout.urls.some((u) => u === '/offline'), JSON.stringify(afterLogout))

  check('0 erreur console/page sur tout le scénario', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 300))

  await browser.close()
  const failed = results.filter((r) => !r.ok).length
  console.log(JSON.stringify({ base: BASE, registrations: regByRoute, sw, total: results.length, passed: results.length - failed, failed }, null, 2))
  process.exit(failed ? 1 : 0)
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2) })
