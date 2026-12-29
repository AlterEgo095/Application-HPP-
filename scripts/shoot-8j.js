const { chromium } = require('@playwright/test')
const { generateSync } = require('otplib')
const fs = require('fs')

const OUT = '/tmp/render-8j'
fs.mkdirSync(OUT, { recursive: true })
const SECRET = 'KBZWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const EXE = '/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome'

;(async () => {
  const browser = await chromium.launch({ executablePath: EXE })

  const landingCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', reducedMotion: 'reduce' })
  const landing = await landingCtx.newPage()
  await landing.goto('http://localhost:3000/', { waitUntil: 'networkidle', timeout: 45000 })
  await landing.waitForTimeout(1200)
  await landing.screenshot({ path: `${OUT}/landing-desktop.png`, fullPage: true })
  console.log('OK landing')
  await landingCtx.close()

  const loginCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR' })
  const lp = await loginCtx.newPage()
  await lp.goto('http://localhost:3000/login', { waitUntil: 'networkidle', timeout: 45000 })
  await lp.waitForTimeout(800)
  await lp.screenshot({ path: `${OUT}/login-desktop.png` })
  console.log('OK login')
  await loginCtx.close()

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', baseURL: 'http://localhost:3000' })
  const res = await ctx.request.post('/api/auth/gestion/login', {
    data: { email: 'commercial@hpph.net', password: 'HppCommercial2026!', totpCode: generateSync({ secret: SECRET }) },
  })
  console.log('login', res.status())
  const page = await ctx.newPage()
  await page.goto('/gestion/dashboard', { waitUntil: 'networkidle', timeout: 45000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${OUT}/dashboard-desktop.png` })
  console.log('OK dashboard')

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR', baseURL: 'http://localhost:3000', storageState: await ctx.storageState() })
  const mp = await mobile.newPage()
  await mp.goto('/gestion/dashboard', { waitUntil: 'networkidle', timeout: 45000 })
  await mp.waitForTimeout(1200)
  await mp.screenshot({ path: `${OUT}/dashboard-mobile.png` })
  console.log('OK dashboard-mobile')

  const dark = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', baseURL: 'http://localhost:3000', colorScheme: 'dark', storageState: await ctx.storageState() })
  await dark.addInitScript(() => { try { localStorage.setItem('theme', 'dark') } catch {} })
  const dp = await dark.newPage()
  await dp.goto('/login', { waitUntil: 'networkidle', timeout: 45000 })
  await dp.waitForTimeout(800)
  await dp.screenshot({ path: `${OUT}/login-dark.png` })
  await dp.goto('/gestion/dashboard', { waitUntil: 'networkidle', timeout: 45000 })
  await dp.waitForTimeout(1200)
  await dp.screenshot({ path: `${OUT}/dashboard-dark.png` })
  console.log('OK dark')

  await browser.close()
})()
