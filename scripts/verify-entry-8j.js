/**
 * verify-entry-8j.js — vérification fonctionnelle + visuelle de la page d'entrée hpph.net/ (correctif 8J).
 * Prérequis : serveur local sur http://localhost:3000 (npm run dev).
 * Sortie : captures dans /tmp/render + rapport JSON sur stdout.
 *
 *   node scripts/verify-entry-8j.js [baseURL]
 */
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')
const { generateSync } = require('otplib')

const BASE = process.argv[2] || 'http://localhost:3000'
const OUT = process.env.OUT_DIR || '/tmp/render'
fs.mkdirSync(OUT, { recursive: true })

const STAFF_EMAIL = 'commercial@hpph.net'
const STAFF_PASSWORD = 'HppCommercial2026!'
const TOTP_SECRET = /COMMERCIAL_TOTP_SECRET\s*=\s*'([^']+)'/.exec(
  fs.readFileSync(path.join(__dirname, '..', 'tests-e2e', 'helpers-p75.ts'), 'utf8'),
)?.[1]

const report = { base: BASE, checks: [], consoleErrors: [], pageErrors: [] }
;(async () => {
  const browser = await chromium.launch()
  const mk = async (viewport) => {
    const ctx = await browser.newContext({ baseURL: BASE, viewport, locale: 'fr-FR' })
    const page = await ctx.newPage()
    page.on('console', (m) => { if (m.type() === 'error') report.consoleErrors.push(m.text().slice(0, 200)) })
    page.on('pageerror', (e) => report.pageErrors.push(String(e).slice(0, 200)))
    return { ctx, page }
  }
  const check = (name, ok, detail = '') => { report.checks.push({ name, ok, detail }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`) }

  // ---------- Desktop 1440×900 ----------
  {
    const { ctx, page } = await mk({ width: 1440, height: 900 })
    await page.goto('/', { waitUntil: 'networkidle' })
    await page.getByTestId('entry-client-card').waitFor()
    const html = await page.content()
    check('desktop: 0 contenu marketing sur /', !/Dubaï|Guangzhou|Demander un devis|Parcours/.test(html))
    check('desktop: titre HPP Import & Export', (await page.locator('h1').innerText()).trim() === 'HPP Import & Export')
    const cols = await page.locator('div.grid').first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    check('desktop: cartes côte à côte (2 colonnes)', cols === 2, `cols=${cols}`)
    const logo = await page.locator('main img').first().evaluate((el) => [el.clientWidth, el.clientHeight, el.complete && el.naturalWidth > 0])
    check('desktop: logo 96px net', logo[0] === 96 && logo[1] === 96 && logo[2], `${logo[0]}x${logo[1]} loaded=${logo[2]}`)
    const btn = page.getByTestId('entry-client-card').locator('span').filter({ hasText: 'Se connecter' }).first()
    const bh = await btn.evaluate((el) => el.getBoundingClientRect().height)
    check('desktop: CTA "Se connecter" ≥ 44px', bh >= 44, `h=${bh}`)
    const qr = page.getByTestId('entry-qr-link')
    check('lien qr.hpph.net (_blank + noopener)', (await qr.getAttribute('href')) === 'https://qr.hpph.net' && (await qr.getAttribute('target')) === '_blank' && /noopener/.test(await qr.getAttribute('rel')))
    await page.screenshot({ path: path.join(OUT, 'entry-desktop-light.png'), fullPage: true })

    // Dark mode via le toggle
    await page.getByRole('button', { name: /mode sombre/ }).click()
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    await page.waitForTimeout(300)
    const bgDark = await page.locator('main').evaluate((el) => getComputedStyle(el).backgroundColor)
    check('desktop: dark mode → fond #0A0E1A', bgDark === 'rgb(10, 14, 26)', bgDark)
    await page.screenshot({ path: path.join(OUT, 'entry-desktop-dark.png'), fullPage: true })
    await page.getByRole('button', { name: /mode clair/ }).click()
    await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))

    // Navigation 1 clic → /login?tab=
    await page.getByTestId('entry-client-card').click()
    await page.waitForURL(/\/login\?tab=client/)
    check('clic "Espace Client" → /login?tab=client', true)
    check('/login?tab=client : onglet Client présélectionné', (await page.getByRole('tab', { name: 'Client', exact: true }).getAttribute('aria-selected')) === 'true')
    await page.goto('/', { waitUntil: 'networkidle' })
    await page.getByTestId('entry-staff-card').click()
    await page.waitForURL(/\/login\?tab=staff/)
    check('clic "Espace Équipe HPP" → /login?tab=staff', true)
    check('/login?tab=staff : onglet Équipe HPP présélectionné', (await page.getByRole('tab', { name: 'Équipe HPP' }).getAttribute('aria-selected')) === 'true')
    // L'onglet reste fonctionnel : bascule manuelle → URL synchronisée
    await page.getByRole('tab', { name: 'Client', exact: true }).click()
    await page.waitForURL(/\/login\?tab=client/)
    check('login: bascule manuelle d’onglet → URL synchronisée', true)
    check('login: Face ID / TOTP / split desktop intacts', (await page.locator('aside').count()) === 1 && (await page.locator('form').count()) === 1)
    await page.screenshot({ path: path.join(OUT, 'login-desktop-staff.png'), fullPage: true })
    await ctx.close()
  }

  // ---------- Mobile 390×844 ----------
  {
    const { ctx, page } = await mk({ width: 390, height: 844 })
    await page.goto('/', { waitUntil: 'networkidle' })
    await page.getByTestId('entry-client-card').waitFor()
    const cols = await page.locator('div.grid').first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    check('mobile: cartes empilées (1 colonne)', cols === 1, `cols=${cols}`)
    const logo = await page.locator('main img').first().evaluate((el) => el.clientWidth)
    check('mobile: logo 72px', logo === 72, `${logo}`)
    const bh = await page.getByTestId('entry-staff-card').locator('span').filter({ hasText: 'Se connecter' }).first().evaluate((el) => el.getBoundingClientRect().height)
    check('mobile: touch target ≥ 44px', bh >= 44, `h=${bh}`)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    check('mobile: pas de débordement horizontal', !overflow)
    await page.screenshot({ path: path.join(OUT, 'entry-mobile-light.png'), fullPage: true })
    await page.getByRole('button', { name: /mode sombre/ }).click()
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    await page.waitForTimeout(300)
    await page.screenshot({ path: path.join(OUT, 'entry-mobile-dark.png'), fullPage: true })
    await ctx.close()
  }

  // ---------- Redirections si session active ----------
  {
    const { ctx, page } = await mk({ width: 1280, height: 800 })
    const stamp = Date.now().toString(36)
    const email = `entry-${stamp}@test.hpph.net`
    const reg = await ctx.request.post('/api/auth/register', {
      data: { name: 'Test Entrée', email, password: 'HppEntry2026!', phone: '+243800000001', company: 'Entry Test' },
    })
    check('prépare session CLIENT (register)', reg.ok(), `status=${reg.status()}`)
    // Le register laisse le compte PENDING (validation HPP) : on approuve côté DB (dev), puis login API.
    const { PrismaClient } = require('@prisma/client')
    const db = new PrismaClient()
    try {
      await db.user.update({ where: { email }, data: { isActive: true } })
      await db.client.update({ where: { email }, data: { status: 'ACTIVE' } })
    } finally {
      await db.$disconnect()
    }
    const clogin = await ctx.request.post('/api/auth/portail/login', { data: { email, password: 'HppEntry2026!' } })
    check('login CLIENT (API)', clogin.ok(), `status=${clogin.status()}`)
    await page.goto('/', { waitUntil: 'networkidle' })
    check('session CLIENT → / redirige vers /portail/home', new URL(page.url()).pathname === '/portail/home', page.url())
    await ctx.close()

    const staff = await browser.newContext({ baseURL: BASE, locale: 'fr-FR' })
    const login = await staff.request.post('/api/auth/gestion/login', {
      data: { email: STAFF_EMAIL, password: STAFF_PASSWORD, totpCode: generateSync({ secret: TOTP_SECRET }) },
    })
    const data = await login.json().catch(() => ({}))
    check('prépare session STAFF (login + TOTP)', login.ok() && data.ok === true, `status=${login.status()}`)
    const sp = await staff.newPage()
    await sp.goto('/', { waitUntil: 'networkidle' })
    check('session STAFF → / redirige vers /gestion/dashboard', new URL(sp.url()).pathname === '/gestion/dashboard', sp.url())
    await staff.close()
  }

  await browser.close()
  const failed = report.checks.filter((c) => !c.ok)
  report.summary = { total: report.checks.length, passed: report.checks.length - failed.length, failed: failed.length, consoleErrors: report.consoleErrors.length, pageErrors: report.pageErrors.length }
  fs.writeFileSync(path.join(OUT, 'verify-entry-report.json'), JSON.stringify(report, null, 2))
  console.log('\n' + JSON.stringify(report.summary))
  if (report.consoleErrors.length) console.log('console errors:', report.consoleErrors)
  if (report.pageErrors.length) console.log('page errors:', report.pageErrors)
  process.exit(failed.length || report.pageErrors.length ? 1 : 0)
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2) })
