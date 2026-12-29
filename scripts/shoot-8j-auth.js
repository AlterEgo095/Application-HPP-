const { chromium } = require('@playwright/test')
const { generateSync } = require('otplib')
const fs = require('fs')

const OUT = '/tmp/render-8j'
fs.mkdirSync(OUT, { recursive: true })

const SECRET = 'KBZWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const EMAIL = 'commercial@hpph.net'
const PASSWORD = 'HppCommercial2026!'

;(async () => {
  const browser = await chromium.launch({
    executablePath: '/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome',
  })

  // Landing full page avec reduced motion → toutes les sections "Reveal" visibles
  const ctxLanding = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'fr-FR',
    reducedMotion: 'reduce',
  })
  const landing = await ctxLanding.newPage()
  await landing.goto('http://localhost:3000/', { waitUntil: 'networkidle', timeout: 45000 })
  await landing.waitForTimeout(1500)
  await landing.screenshot({ path: `${OUT}/landing-desktop-full.png`, fullPage: true })
  console.log('OK landing-desktop-full')
  await ctxLanding.close()

  // Login staff via API + TOTP
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'fr-FR',
    baseURL: 'http://localhost:3000',
  })
  const res = await ctx.request.post('/api/auth/gestion/login', {
    data: { email: EMAIL, password: PASSWORD, totpCode: generateSync({ secret: SECRET }) },
  })
  const data = await res.json().catch(() => ({}))
  console.log('login', res.status(), data.ok, data.error ?? '')
  if (!res.ok() || !data.ok) {
    await browser.close()
    process.exit(1)
  }

  const page = await ctx.newPage()
  await page.goto('/gestion/dashboard', { waitUntil: 'networkidle', timeout: 45000 })
  await page.waitForTimeout(2000)
  await page.screenshot({ path: `${OUT}/dashboard-desktop.png` })
  console.log('OK dashboard-desktop', page.url())

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'fr-FR',
    baseURL: 'http://localhost:3000',
    storageState: await ctx.storageState(),
  })
  const mp = await mobile.newPage()
  await mp.goto('/gestion/dashboard', { waitUntil: 'networkidle', timeout: 45000 })
  await mp.waitForTimeout(2000)
  await mp.screenshot({ path: `${OUT}/dashboard-mobile.png` })
  console.log('OK dashboard-mobile', mp.url())

  await browser.close()
})()
