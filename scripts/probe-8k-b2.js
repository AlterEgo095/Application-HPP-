/**
 * Phase 8K-B2 — captures d'écran prod build (markdown + toast basique).
 * Usage : node scripts/probe-8k-b2.js [base]   (défaut http://127.0.0.1:3002)
 * Sortie : docs/8k-b2/b2-markdown.png · docs/8k-b2/b2-toast-basique.png
 */
const { chromium } = require('playwright')
const { generateSync } = require('otplib')
const fs = require('fs')
const path = require('path')

const BASE = process.argv[2] || 'http://127.0.0.1:3002'
const OUT = path.join(__dirname, '..', 'docs', '8k-b2')
fs.mkdirSync(OUT, { recursive: true })

const SSE_HEADERS = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform' }
const SSE_MD = [
  'event: open\ndata: {"ok":true}\n\n',
  'event: token\ndata: {"t":"**Résumé du jour**\\n\\n"}\n\n',
  'event: token\ndata: {"t":"- **Clients actifs** : 42\\n- Devis en attente : 3\\n\\n"}\n\n',
  'event: token\ndata: {"t":"| Mois | CA USD |\\n|---|---|\\n| Déc | 1 500 |\\n\\n"}\n\n',
  'event: token\ndata: {"t":"**Impayées** : 2 factures dont **1 en retard** — priorité aux retards."}\n\n',
  'event: done\ndata: {"fallbackUsed":false,"iaAvailable":true,"provider":"nvidia","mode":"stream"}\n\n',
].join('')
const SSE_FALLBACK = [
  'event: open\ndata: {"ok":true}\n\n',
  'event: fallback\ndata: {"response":"Réponse rule-based de secours — 42 clients actifs, 3 devis en attente.","suggestions":["Résumé du jour","Clients à relancer","Top 5 clients","Factures impayées","Expéditions en transit"]}\n\n',
  'event: done\ndata: {"fallbackUsed":true,"iaAvailable":false,"mode":"stream"}\n\n',
].join('')

function mockChat(body) {
  return async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fulfill({ status: 200, headers: SSE_HEADERS, body })
  }
}

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const totp = generateSync({ secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' })
  const res = await ctx.request.post(BASE + '/api/auth/gestion/login', {
    data: { email: 'admin-e2e@hpph.net', password: 'HppE2EAdmin2026!', totpCode: totp },
  })
  if (!res.ok()) throw new Error('login ADMIN ' + res.status() + ' ' + (await res.text()))
  const page = await ctx.newPage()

  // 1. markdown rendu (gras, liste, tableau)
  await page.route('**/api/gestion/assistant/chat', mockChat(SSE_MD))
  await page.goto(BASE + '/gestion/assistant')
  await page.getByTestId('assistant-chat').waitFor({ timeout: 30_000 })
  await page.getByLabel("Message à l'assistant").fill('Résumé du jour')
  await page.getByRole('button', { name: 'Envoyer le message' }).click()
  await page.getByTestId('assistant-markdown').first().waitFor({ timeout: 15_000 })
  await page.waitForTimeout(800)
  await page.screenshot({ path: path.join(OUT, 'b2-markdown.png') })
  console.log('OK b2-markdown.png')

  // 2. fallback transparent + toast mode basique
  await page.route('**/api/gestion/assistant/chat', mockChat(SSE_FALLBACK))
  await page.getByLabel("Message à l'assistant").fill('Clients à relancer')
  await page.getByRole('button', { name: 'Envoyer le message' }).click()
  await page.getByText('Réponse générée hors IA (mode basique)').waitFor({ timeout: 15_000 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(OUT, 'b2-toast-basique.png') })
  console.log('OK b2-toast-basique.png')

  await browser.close()
  console.log('CAPTURES OK')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
