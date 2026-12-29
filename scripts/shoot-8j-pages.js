const { chromium } = require('@playwright/test')
const { generateSync } = require('otplib')
const fs = require('fs')

const OUT = '/tmp/render-8j'
fs.mkdirSync(OUT, { recursive: true })
const SECRET = 'KBZWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'

;(async () => {
  const browser = await chromium.launch({
    executablePath: '/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome',
  })
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'fr-FR',
    baseURL: 'http://localhost:3000',
  })
  const res = await ctx.request.post('/api/auth/gestion/login', {
    data: {
      email: 'commercial@hpph.net',
      password: 'HppCommercial2026!',
      totpCode: generateSync({ secret: SECRET }),
    },
  })
  console.log('login', res.status())
  const page = await ctx.newPage()
  for (const [name, url] of [
    ['clients-desktop', '/gestion/clients'],
    ['pipeline-desktop', '/gestion/pipeline'],
    ['quotes-desktop', '/gestion/quotes'],
    ['shipments-desktop', '/gestion/shipments'],
  ]) {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 })
    await page.waitForTimeout(1800)
    await page.screenshot({ path: `${OUT}/${name}.png` })
    console.log('OK', name, page.url())
  }
  await browser.close()
})()
