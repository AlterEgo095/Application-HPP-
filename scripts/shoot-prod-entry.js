/**
 * shoot-prod-entry.js — contrôle visuel navigateur de la page d'entrée en PRODUCTION (https://hpph.net).
 * Lecture seule : aucune création de compte, aucun login. Captures dans /tmp/render-prod.
 *
 *   node scripts/shoot-prod-entry.js [baseURL]
 */
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')

const BASE = process.argv[2] || 'https://hpph.net'
const OUT = process.env.OUT_DIR || '/tmp/render-prod'
fs.mkdirSync(OUT, { recursive: true })

;(async () => {
  const browser = await chromium.launch()
  const errors = []
  const results = []
  const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`) }
  const mk = async (viewport) => {
    const ctx = await browser.newContext({ viewport, locale: 'fr-FR' })
    const page = await ctx.newPage()
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)) })
    page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 160)))
    return { ctx, page }
  }

  for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const { ctx, page } = await mk(viewport)
    const res = await page.goto(BASE + '/', { waitUntil: 'networkidle' })
    check(`${label}: / → 200`, res.status() === 200, `status=${res.status()}`)
    await page.getByTestId('entry-client-card').waitFor()
    check(`${label}: 2 cartes (Client + Équipe)`, (await page.getByTestId('entry-client-card').count()) === 1 && (await page.getByTestId('entry-staff-card').count()) === 1)
    const marketing = await page.evaluate(() => /Dubaï|Guangzhou|Demander un devis|Parcours en/.test(document.body.innerText))
    check(`${label}: 0 texte marketing visible`, !marketing)
    const cols = await page.locator('div.grid').first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
    check(`${label}: grille ${label === 'desktop' ? '2 colonnes' : '1 colonne'}`, cols === (label === 'desktop' ? 2 : 1), `cols=${cols}`)
    await page.screenshot({ path: path.join(OUT, `prod-entry-${label}-light.png`), fullPage: true })
    await page.getByRole('button', { name: /mode sombre/ }).click()
    await page.waitForFunction(() => document.documentElement.classList.contains('dark'))
    await page.waitForTimeout(300)
    const bg = await page.locator('main').evaluate((el) => getComputedStyle(el).backgroundColor)
    check(`${label}: dark mode → fond sombre`, bg === 'rgb(10, 14, 26)', bg)
    await page.screenshot({ path: path.join(OUT, `prod-entry-${label}-dark.png`), fullPage: true })
    await page.getByRole('button', { name: /mode clair/ }).click()
    await page.waitForFunction(() => !document.documentElement.classList.contains('dark'))
    // Navigation 1 clic
    await page.getByTestId('entry-client-card').click()
    await page.waitForURL(/\/login\?tab=client/)
    check(`${label}: carte Client → /login?tab=client`, true)
    check(`${label}: onglet Client actif`, (await page.getByRole('tab', { name: 'Client', exact: true }).getAttribute('aria-selected')) === 'true')
    if (label === 'desktop') await page.screenshot({ path: path.join(OUT, 'prod-login-client.png'), fullPage: true })
    await page.goto(BASE + '/', { waitUntil: 'networkidle' })
    await page.getByTestId('entry-staff-card').click()
    await page.waitForURL(/\/login\?tab=staff/)
    check(`${label}: carte Équipe → /login?tab=staff`, true)
    check(`${label}: onglet Équipe HPP actif`, (await page.getByRole('tab', { name: 'Équipe HPP' }).getAttribute('aria-selected')) === 'true')
    const split = await page.locator('aside').count()
    check(`${label}: design login 8J intact (panneau brand)`, split === 1)
    // Lien qr.hpph.net
    await page.goto(BASE + '/', { waitUntil: 'networkidle' })
    const [popup] = await Promise.all([
      page.waitForEvent('popup', { timeout: 20000 }).catch(() => null),
      page.getByTestId('entry-qr-link').click(),
    ])
    check(`${label}: lien « Découvrir notre entreprise » → qr.hpph.net (nouvel onglet)`, !!popup && popup.url().startsWith('https://qr.hpph.net'), popup ? popup.url() : 'no popup')
    if (popup) await popup.close()
    await ctx.close()
  }
  await browser.close()
  check('0 erreur console / page', errors.length === 0, `${errors.length}`)
  if (errors.length) console.log(errors)
  const failed = results.filter((r) => !r).length
  console.log(JSON.stringify({ total: results.length, passed: results.length - failed, failed, consoleErrors: errors.length }))
  process.exit(failed ? 1 : 0)
})().catch((e) => { console.error('SCRIPT ERROR', e); process.exit(2) })
