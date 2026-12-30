/** Debug ponctuel 8K-B1 : navigation /gestion/dashboard online sous SW v4 réordonné. */
const { chromium } = require('@playwright/test')
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ baseURL: 'http://localhost:3002' })
  const p = await ctx.newPage()
  p.on('console', (m) => console.log('[console]', m.type(), m.text().slice(0, 150)))
  p.on('requestfailed', (r) => console.log('[reqfail]', r.url().slice(0, 100), r.failure()?.errorText))
  p.on('response', (r) => { if (r.url().includes('/gestion') || r.url().endsWith('/login')) console.log('[resp]', r.status(), r.url().slice(0, 100)) })
  try {
    const resp = await p.goto('/gestion/dashboard', { waitUntil: 'domcontentloaded', timeout: 15000 })
    console.log('goto OK', resp?.status(), p.url())
  } catch (e) {
    console.log('goto FAIL', String(e).slice(0, 200))
  }
  await b.close()
})()
