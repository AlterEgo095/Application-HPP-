/** Debug ponctuel 8K-B1 : séquence probe exacte (/ → /login → /gestion/dashboard) avec SW actif. */
const { chromium } = require('@playwright/test')
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ baseURL: 'http://localhost:3002', viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
  const p = await ctx.newPage()
  p.on('console', (m) => { if (m.type() === 'error') console.log('[console-err]', m.text().slice(0, 150)) })
  p.on('requestfailed', (r) => console.log('[reqfail]', r.url().slice(0, 110), r.failure()?.errorText))
  p.on('response', (r) => { if (r.url().includes('/gestion/dashboard') || r.url().endsWith('/login') || r.url().endsWith('/')) console.log('[resp]', r.status(), r.url().slice(0, 90)) })

  for (const r of ['/', '/login', '/gestion/dashboard']) {
    try {
      const resp = await p.goto(r, { waitUntil: 'networkidle', timeout: 20000 })
      const regs = await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)
      const state = await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations())[0]?.active?.state || 'none')
      console.log(`goto ${r} OK status=${resp?.status()} url=${p.url().slice(0, 80)} regs=${regs} sw=${state}`)
    } catch (e) {
      console.log(`goto ${r} FAIL ${String(e).slice(0, 120)}`)
    }
  }
  await b.close()
})()
