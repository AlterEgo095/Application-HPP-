/** Debug ponctuel 8K-B1 : contenu du cache SW + rejet éventuel de cache.add('/'). */
const { chromium } = require('@playwright/test')
;(async () => {
  const b = await chromium.launch()
  const p = await (await b.newContext({ baseURL: 'http://localhost:3002' })).newPage()
  await p.goto('/', { waitUntil: 'networkidle' })
  await p.waitForTimeout(1200)
  const dbg = await p.evaluate(async () => {
    const keys = await caches.keys()
    const urls = []
    for (const k of keys) { const c = await caches.open(k); for (const r of await c.keys()) urls.push(r.url) }
    let addErr = ''
    try { const c = await caches.open(keys[0]); await c.add('/') } catch (e) { addErr = String(e) }
    const after = []
    for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) after.push(r.url) }
    return { keys, urls, addErr, after }
  })
  console.log(JSON.stringify(dbg, null, 2))
  await b.close()
})()
