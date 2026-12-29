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
    colorScheme: 'dark',
  })
  await ctx.addInitScript(() => {
    try { localStorage.setItem('theme', 'dark') } catch {}
  })

  const login = await ctx.request.post('/api/auth/gestion/login', {
    data: {
      email: 'commercial@hpph.net',
      password: 'HppCommercial2026!',
      totpCode: generateSync({ secret: SECRET }),
    },
  })
  console.log('login', login.status())

  const page = await ctx.newPage()
  await page.goto('/login', { waitUntil: 'networkidle', timeout: 45000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/login-dark.png` })
  console.log('OK login-dark')

  await page.goto('/', { waitUntil: 'networkidle', timeout: 45000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/landing-dark.png` })
  console.log('OK landing-dark')

  await page.goto('/gestion/dashboard', { waitUntil: 'networkidle', timeout: 45000 })
  await page.waitForTimeout(2000)
  await page.screenshot({ path: `${OUT}/dashboard-dark.png` })
  console.log('OK dashboard-dark', page.url())

  await browser.close()
})()
