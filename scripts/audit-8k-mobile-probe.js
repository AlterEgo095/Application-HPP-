/**
 * PHASE 8K — Sonde AUDIT ONLY (lecture seule) contre https://hpph.net
 * Mesures perçues mobile 390x844 DPR3 (iPhone-like) :
 *  - navigation timings (TTFB, FCP, LCP, CLS) via PerformanceObserver
 *  - poids JS/CSS transféré (performance resource entries)
 *  - erreurs console / exceptions
 *  - polices effectives (computed font-family + document.fonts)
 *  - service worker : nb de registrations sur chaque page (preuve gap global)
 *  - captures : / light + dark, /login dark, redirect /gestion/dashboard sans cookie
 * Sortie : docs/8k-audit/probe-results.json + *.png
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'docs', '8k-audit');
fs.mkdirSync(OUT, { recursive: true });

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

async function probe(browser, url, { dark = false, shot = null } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: UA,
    colorScheme: dark ? 'dark' : 'light',
    locale: 'fr-FR',
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => consoleErrors.push('PAGEERROR ' + String(e).slice(0, 300)));
  const t0 = Date.now();
  const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
  const nav = await page.evaluate(() => {
    const perf = performance.getEntriesByType('navigation')[0] || {};
    const paints = performance.getEntriesByType('paint');
    const res = performance.getEntriesByType('resource');
    const js = res.filter((r) => /\/_next\/static\/.*\.js/.test(r.name)).reduce((s, r) => s + (r.transferSize || r.encodedBodySize || 0), 0);
    const css = res.filter((r) => /\/_next\/static\/.*\.css/.test(r.name)).reduce((s, r) => s + (r.transferSize || r.encodedBodySize || 0), 0);
    return {
      ttfb: Math.round(perf.responseStart || 0),
      domContentLoaded: Math.round(perf.domContentLoadedEventEnd || 0),
      fcp: Math.round((paints.find((p) => p.name === 'first-contentful-paint') || {}).startTime || 0),
      jsBytes: js, cssBytes: css, jsCount: res.filter((r) => /\/_next\/static\/.*\.js/.test(r.name)).length,
    };
  });
  // LCP + CLS (buffered observer)
  const webvitals = await page.evaluate(() => new Promise((resolve) => {
    let lcp = 0, cls = 0;
    try {
      new PerformanceObserver((l) => { const e = l.getEntries(); if (e.length) lcp = e[e.length - 1].startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    } catch { /* observe non supporté */ }
    setTimeout(() => resolve({ lcp: Math.round(lcp), cls: Math.round(cls * 1000) / 1000 }), 1200);
  }));
  const fonts = await page.evaluate(() => ({
    bodyFamily: getComputedStyle(document.body).fontFamily.slice(0, 80),
    geistLoaded: document.fonts.check('16px "Geist"') || document.fonts.check('16px "Geist Sans"'),
    darkClass: document.documentElement.classList.contains('dark'),
  }));
  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { supported: false, registrations: -1 };
    const regs = await navigator.serviceWorker.getRegistrations();
    return { supported: true, registrations: regs.length };
  });
  const finalUrl = page.url();
  const status = resp ? resp.status() : 0;
  if (shot) await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
  await ctx.close();
  return { url, finalUrl, status, elapsedMs: Date.now() - t0, nav, webvitals, fonts, sw, consoleErrors };
}

(async () => {
  const browser = await chromium.launch({
    executablePath: '/home/z/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome',
    args: ['--no-sandbox'],
  });
  const results = {};
  results['home-light'] = await probe(browser, 'https://hpph.net/', { shot: 'home-mobile-light.png' });
  results['home-dark'] = await probe(browser, 'https://hpph.net/', { dark: true, shot: 'home-mobile-dark.png' });
  results['login-dark'] = await probe(browser, 'https://hpph.net/login?tab=client', { dark: true, shot: 'login-mobile-dark.png' });
  results['gestion-no-session'] = await probe(browser, 'https://hpph.net/gestion/dashboard', { dark: true, shot: 'gestion-redirect-dark.png' });
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'probe-results.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
})().catch((e) => { console.error('PROBE FAIL', e); process.exit(1); });
