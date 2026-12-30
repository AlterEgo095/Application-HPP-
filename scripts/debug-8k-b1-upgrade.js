/** Debug ponctuel 8K-B1 : cycle unregister → register → activate (purge des caches ≠ v4). */
const { chromium } = require('@playwright/test')
;(async () => {
  const b = await chromium.launch()
  const ctx = await b.newContext({ baseURL: 'http://localhost:3002' })
  const p = await ctx.newPage()
  await p.goto('/', { waitUntil: 'networkidle' })
  await p.waitForTimeout(800)
  const before = await p.evaluate(async () => ({
    regs: (await navigator.serviceWorker.getRegistrations()).map(r => ({ s: r.active?.state })),
    keys: await caches.keys(),
  }))
  console.log('AVANT :', JSON.stringify(before))

  const step = await p.evaluate(async () => {
    // 1. seed fake v3
    const c = await caches.open('hpp-sw-v3')
    await c.put('/gestion/dashboard', new Response('<html>x</html>', { headers: { 'Content-Type': 'text/html' } }))
    // 2. unregister all
    const regs = await navigator.serviceWorker.getRegistrations()
    for (const r of regs) await r.unregister()
    await caches.delete('hpp-sw-v4')
    const mid = { keysAfterUnreg: await caches.keys(), ctrl: !!navigator.serviceWorker.controller }
    // 3. re-register
    const reg = await navigator.serviceWorker.register('/sw.js')
    return { mid, regState: { installing: !!reg.installing, waiting: !!reg.waiting, active: !!reg.active } }
  })
  console.log('ÉTAPE :', JSON.stringify(step))

  await new Promise(r => setTimeout(r, 2500))
  const after = await p.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations()
    const v4 = await caches.open('hpp-sw-v4')
    const urls = (await v4.keys()).map(r => r.url.replace(location.origin, ''))
    return {
      regs: regs.map(r => ({ installing: !!r.installing, waiting: !!r.waiting, active: r.active?.state })),
      keys: await caches.keys(),
      v4urls: urls,
    }
  })
  console.log('APRÈS :', JSON.stringify(after, null, 1))
  await b.close()
})()
