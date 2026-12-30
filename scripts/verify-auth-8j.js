/**
 * verify-auth-8j.js — audits d'authentification (8J-sécurité) contre un serveur HPP.
 *
 * Cible par défaut : build standalone local (http://127.0.0.1:3002) démarré avec
 * DATABASE_URL=file:/tmp/auth-test.db et HPP_AUTH_SECRET=<secret> (mêmes variables pour ce script).
 * Mode `--prod` : contrôles SANS cookie uniquement (aucune création de compte, aucun login).
 *
 *   DATABASE_URL=file:/tmp/auth-test.db HPP_AUTH_SECRET=... node scripts/verify-auth-8j.js [baseURL] [--prod]
 */
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')
const { generateSync } = require('otplib')
const { SignJWT } = require('jose')

const args = process.argv.slice(2)
const PROD = args.includes('--prod')
const BASE = args.find((a) => !a.startsWith('--')) || 'http://127.0.0.1:3002'
const SECRET = process.env.HPP_AUTH_SECRET || ''
const STAFF_EMAIL = 'commercial@hpph.net'
const STAFF_PASSWORD = 'HppCommercial2026!'
const TOTP_SECRET = /COMMERCIAL_TOTP_SECRET\s*=\s*'([^']+)'/.exec(
  fs.readFileSync(path.join(__dirname, '..', 'tests-e2e', 'helpers-p75.ts'), 'utf8'),
)?.[1]

const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`) }

function reqCtx(base, cookies) {
  // Mini client HTTP avec cookie jar manuel (Node 24 : fetch natif)
  const headers = { 'Accept-Language': 'fr-FR' }
  if (cookies && cookies.length) headers.Cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ')
  return {
    async get(p, extra = {}) {
      const r = await fetch(base + p, { redirect: 'manual', headers: { ...headers, ...extra } })
      return { status: r.status, location: r.headers.get('location') || '', cache: r.headers.get('cache-control') || '', body: await r.text() }
    },
    async post(p, body) {
      const r = await fetch(base + p, { method: 'POST', redirect: 'manual', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      const setCookies = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((sc) => {
        const [pair] = sc.split(';')
        const idx = pair.indexOf('=')
        return { name: pair.slice(0, idx).trim(), value: pair.slice(idx + 1).trim() }
      })
      let data = {}
      try { data = await r.json() } catch { /* non-JSON */ }
      return { status: r.status, ok: r.ok, data, cookies: setCookies }
    },
  }
}

async function unauthSuite(label, base) {
  const c = reqCtx(base)
  for (const p of ['/gestion/dashboard', '/gestion/clients', '/gestion/containers', '/gestion/assistant', '/portail/home', '/portail/shipments', '/portail/profile/consent']) {
    const r = await c.get(p)
    check(`${label} ${p} sans cookie → 307 /login`, r.status === 307 && r.location.startsWith('/login'), `status=${r.status} location=${r.location}`)
  }
  for (const p of ['/api/gestion/clients', '/api/gestion/dashboard', '/api/portail/me', '/api/portail/shipments']) {
    const r = await c.get(p, { Accept: 'application/json' })
    check(`${label} ${p} sans cookie → 401`, r.status === 401, `status=${r.status}`)
  }
  const r = await c.get('/gestion/dashboard')
  check(`${label} 307 protégé → Cache-Control no-store`, /no-store/.test(r.cache), r.cache)
  const r401 = await c.get('/api/gestion/clients', { Accept: 'application/json' })
  check(`${label} 401 API → Cache-Control no-store`, /no-store/.test(r401.cache), r401.cache)
  const home = await c.get('/')
  check(`${label} / sans cookie → 200 page d'entrée (2 cartes, 0 marketing)`, home.status === 200 && home.body.includes('entry-client-card') && home.body.includes('entry-staff-card') && !/Dubaï|Demander un devis/.test(home.body), `status=${home.status}`)
}

async function sessionSuite(base, db) {
  const stamp = Date.now().toString(36)
  // --- CLIENT ---
  const anon = reqCtx(base)
  const email = `auth-${stamp}@test.hpph.net`
  const reg = await anon.post('/api/auth/register', { name: 'Audit Auth', email, password: 'HppAuth2026!', phone: '+243800000002', company: 'Audit' })
  check('prépare compte CLIENT (register)', reg.ok, `status=${reg.status}`)
  await db.user.update({ where: { email }, data: { isActive: true } })
  await db.client.update({ where: { email }, data: { status: 'ACTIVE' } })
  const clogin = await anon.post('/api/auth/portail/login', { email, password: 'HppAuth2026!' })
  check('login CLIENT → 200', clogin.ok, `status=${clogin.status}`)
  const clientCookies = clogin.cookies
  const client = reqCtx(base, clientCookies)
  const cp = await client.get('/portail/home')
  check('CLIENT : /portail/home → 200 + no-store', cp.status === 200 && /no-store/.test(cp.cache), `status=${cp.status} cache=${cp.cache}`)
  check('CLIENT : /portail/home rend le shell portail (pas une erreur)', cp.body.includes('Portail') || cp.body.includes('portail'), `size=${cp.body.length}`)
  const cg = await client.get('/gestion/dashboard')
  check('CLIENT sur /gestion/dashboard → 307 /login (pas de contenu staff)', cg.status === 307 && cg.location.startsWith('/login'), `status=${cg.status}`)
  check('CLIENT : /gestion/dashboard ne contient pas le shell staff', !/GestionNav|Tableau de bord/.test(cg.body), `size=${cg.body.length}`)
  const cga = await client.get('/api/gestion/clients', { Accept: 'application/json' })
  check('CLIENT sur /api/gestion/clients → 403', cga.status === 403, `status=${cga.status}`)
  const cme = await client.get('/api/portail/me', { Accept: 'application/json' })
  check('CLIENT sur /api/portail/me → 200', cme.status === 200, `status=${cme.status}`)
  const cHome = await client.get('/')
  check('CLIENT connecté : / → 307 /portail/home', cHome.status === 307 && cHome.location.includes('/portail/home'), `status=${cHome.status} location=${cHome.location}`)

  // --- STAFF (COMMERCIAL, TOTP déterministe) ---
  await db.user.update({ where: { email: STAFF_EMAIL }, data: { totpSecret: TOTP_SECRET, backupCodes: null, isActive: true } })
  const sAnon = reqCtx(base)
  const slogin = await sAnon.post('/api/auth/gestion/login', { email: STAFF_EMAIL, password: STAFF_PASSWORD, totpCode: generateSync({ secret: TOTP_SECRET }) })
  check('login STAFF (TOTP) → 200', slogin.ok && slogin.data.ok === true, `status=${slogin.status}`)
  const staffCookies = slogin.cookies
  const staff = reqCtx(base, staffCookies)
  const sg = await staff.get('/gestion/dashboard')
  check('STAFF : /gestion/dashboard → 200 + no-store', sg.status === 200 && /no-store/.test(sg.cache), `status=${sg.status} cache=${sg.cache}`)
  check('STAFF : /gestion/dashboard rend le shell staff', /GestionNav|Tableau de bord|dashboard/i.test(sg.body), `size=${sg.body.length}`)
  const sp = await staff.get('/portail/home')
  check('STAFF sur /portail/home → 307 /login (pas de contenu client)', sp.status === 307 && sp.location.startsWith('/login'), `status=${sp.status}`)
  const spa = await staff.get('/api/portail/me', { Accept: 'application/json' })
  check('STAFF sur /api/portail/me → 403', spa.status === 403, `status=${spa.status}`)
  const sga = await staff.get('/api/gestion/clients', { Accept: 'application/json' })
  check('STAFF sur /api/gestion/clients → 200', sga.status === 200, `status=${sga.status}`)
  const sHome = await staff.get('/')
  check('STAFF connecté : / → 307 /gestion/dashboard', sHome.status === 307 && sHome.location.includes('/gestion/dashboard'), `status=${sHome.status} location=${sHome.location}`)

  // --- Session EXPIRÉE (JWT signé avec le secret du serveur, exp passé) ---
  const staffUser = await db.user.findUnique({ where: { email: STAFF_EMAIL }, select: { id: true, tokenVersion: true } })
  const expired = await new SignJWT({ role: 'COMMERCIAL', scope: 'GESTION', ver: staffUser.tokenVersion })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(staffUser.id).setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
    .setExpirationTime(Math.floor(Date.now() / 1000) - 60).sign(new TextEncoder().encode(SECRET))
  const expCtx = reqCtx(base, [{ name: 'hpp_gestion_session', value: expired }])
  const eg = await expCtx.get('/gestion/dashboard')
  check('Session EXPIRÉE : /gestion/dashboard → 307 /login', eg.status === 307 && eg.location.startsWith('/login'), `status=${eg.status}`)
  const ega = await expCtx.get('/api/gestion/clients', { Accept: 'application/json' })
  check('Session EXPIRÉE : /api/gestion/clients → 401', ega.status === 401, `status=${ega.status}`)

  // --- Session RÉVOQUÉE (tokenVersion incrémenté : JWT encore valide, DB invalidée) ---
  await db.user.update({ where: { email: STAFF_EMAIL }, data: { tokenVersion: { increment: 1 } } })
  const rg = await staff.get('/gestion/dashboard')
  check('Session RÉVOQUÉE (tokenVersion) : /gestion/dashboard → 307 via layout serveur', rg.status === 307 && rg.location.startsWith('/login'), `status=${rg.status} location=${rg.location}`)
  check('Session RÉVOQUÉE : le corps de la réponse ne contient aucun shell/page staff', !/GestionNav|Tableau de bord|bottom-nav/i.test(rg.body), `size=${rg.body.length}`)
  const rga = await staff.get('/api/gestion/clients', { Accept: 'application/json' })
  check('Session RÉVOQUÉE : /api/gestion/clients → 401', rga.status === 401, `status=${rga.status}`)

  // --- Utilisateur DÉSACTIVÉ (JWT valide, isActive=false) ---
  const slogin2 = await reqCtx(base).post('/api/auth/gestion/login', { email: STAFF_EMAIL, password: STAFF_PASSWORD, totpCode: generateSync({ secret: TOTP_SECRET }) })
  check('re-login STAFF après révocation → 200', slogin2.ok, `status=${slogin2.status}`)
  await db.user.update({ where: { email: STAFF_EMAIL }, data: { isActive: false } })
  const dg = await reqCtx(base, slogin2.cookies).get('/gestion/dashboard')
  check('Utilisateur DÉSACTIVÉ : /gestion/dashboard → 307 /login', dg.status === 307 && dg.location.startsWith('/login'), `status=${dg.status}`)
  await db.user.update({ where: { email: STAFF_EMAIL }, data: { isActive: true } })
  return staffCookies
}

async function serviceWorkerSuite(base, staffCookies) {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 800 }, locale: 'fr-FR' })
  const page = await ctx.newPage()
  const consoleErrors = []
  page.on('pageerror', (e) => consoleErrors.push(String(e)))
  // 1. Enregistrement du SW (page /app) + contrôle de version
  await page.goto('/app', { waitUntil: 'networkidle' })
  await page.evaluate(() => navigator.serviceWorker.register('/sw.js'))
  await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; await r.update() })
  const swState = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations()
    const active = regs.find((r) => r.active)?.active
    return { count: regs.length, state: active?.state, script: active?.scriptURL }
  })
  check('SW enregistré et actif (/sw.js v3)', swState.count >= 1 && /\/sw\.js$/.test(swState.script || ''), JSON.stringify(swState))
  // 2. Session staff injectée dans le contexte navigateur
  await ctx.addCookies(staffCookies.map((c) => ({ name: c.name, value: c.value, url: base })))
  const resp = await page.goto('/gestion/dashboard', { waitUntil: 'networkidle' })
  check('navigateur STAFF : /gestion/dashboard → 200 (session valide)', resp.status() === 200, `status=${resp.status()}`)
  const cc = resp.headers()['cache-control'] || ''
  check('navigateur STAFF : réponse /gestion/dashboard Cache-Control no-store', /no-store/.test(cc), cc)
  // 3. Contenu du cache SW après visite d'une page privée
  await page.waitForTimeout(800)
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys()
    const urls = []
    for (const k of keys) { const c = await caches.open(k); for (const r of await c.keys()) urls.push(r.url) }
    return { keys, urls }
  })
  const privateCached = cached.urls.filter((u) => /\/(gestion|portail)\/|\/api\/gestion\//.test(u))
  const htmlCached = cached.urls.filter((u) => /\.next\/static|\/_next\//.test(u) === false && !/\.(png|jpg|jpeg|svg|webp|ico|woff2?|ttf|webmanifest)$|\/api\/portail\//.test(u))
  check('cache SW : aucune URL privée (/gestion, /portail, /api/gestion)', privateCached.length === 0, JSON.stringify(privateCached.slice(0, 3)))
  check('cache SW : aucun HTML de page', htmlCached.length === 0, JSON.stringify(htmlCached.slice(0, 3)))
  // 4. Déconnexion depuis la page (via le SW) → purge des caches
  await page.evaluate(() => fetch('/api/auth/gestion/logout', { method: 'POST' }))
  await page.waitForTimeout(600)
  const afterLogout = await page.evaluate(async () => caches.keys())
  check('déconnexion → caches SW purgés', afterLogout.length === 0, JSON.stringify(afterLogout))
  // 5. Après déconnexion : navigation → /login (jamais la page admin depuis un cache)
  const resp2 = await page.goto('/gestion/dashboard', { waitUntil: 'networkidle' })
  const finalUrl = page.url()
  check('après déconnexion : /gestion/dashboard → /login (307 suivi), pas de HTML admin en cache', /\/login/.test(finalUrl) && resp2.status() === 200 && !(await page.content()).includes('Tableau de bord'), `url=${finalUrl}`)
  check('SW : 0 erreur de page', consoleErrors.length === 0, consoleErrors.join(' | '))
  await browser.close()
}

;(async () => {
  const { PrismaClient } = require('@prisma/client')
  const db = new PrismaClient()
  try {
    await unauthSuite(PROD ? 'PROD' : 'LOCAL', BASE)
    if (!PROD) {
      const staffCookies = await sessionSuite(BASE, db)
      await serviceWorkerSuite(BASE, staffCookies)
    }
  } finally {
    await db.$disconnect()
  }
  const failed = results.filter((r) => !r).length
  console.log(JSON.stringify({ mode: PROD ? 'prod-read-only' : 'local-full', total: results.length, passed: results.length - failed, failed }))
  process.exit(failed ? 1 : 0)
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2) })
