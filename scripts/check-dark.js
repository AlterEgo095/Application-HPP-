const { chromium } = require('@playwright/test')
;(async () => {
  const b = await chromium.launch({ executablePath: '/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome' })
  const c = await b.newContext({ viewport:{width:1440,height:900}, locale:'fr-FR', colorScheme:'dark', baseURL:'http://localhost:3000' })
  await c.addInitScript(() => { try { localStorage.setItem('theme','dark') } catch {} })
  const p = await c.newPage()
  await p.goto('/login', { waitUntil:'networkidle' })
  await p.waitForTimeout(1000)
  const rules = await p.evaluate(() => {
    const out = []
    for (const sheet of document.styleSheets) {
      let list; try { list = sheet.cssRules } catch { continue }
      for (const r of list) {
        const t = r.cssText || ''
        if (t.includes('hpp-on-white') || (t.includes('.dark') && t.includes('text-gray-900'))) out.push(t.slice(0,220))
      }
    }
    return out
  })
  console.log(rules.join('\n'))
  await b.close()
})()
