/**
 * Phase 8E — éditeur riche TipTap + variables + sanitization (§7 8E).
 * 1. Éditer notes devis (UI TipTap) + {{client.name}} → PDF contient le nom résolu
 * 2. Facture DRAFT + {{invoice.totalFormatted}} → PDF contient le montant résolu
 * 3. Injection XSS → stockage sanitizé serveur + DOM sans script
 * 4. Variable inconnue → vide dans le PDF (log VARIABLE_UNKNOWN côté serveur)
 */
import { test, expect } from '@playwright/test'
import { inflateSync } from 'zlib'
import { loginStaff } from './helpers'

/**
 * Extraction du texte d'un PDF (identique à tests-unit/rich-text-8e.test.ts) :
 * streams FlateDecode inflatés puis opérandes hex <...> + littéraux (...)
 * concaténés dans l'ordre — le kerning scinde les runs, on recolle.
 */
function pdfText(buf: Buffer): string {
  let inflated = ''
  let idx = 0
  for (;;) {
    const s = buf.indexOf('stream', idx)
    if (s === -1) break
    const e = buf.indexOf('endstream', s)
    if (e === -1) break
    const chunk = buf.subarray(s + 6, e)
    const zStart = chunk.indexOf(Buffer.from([0x78]))
    if (zStart >= 0) {
      try {
        inflated += inflateSync(chunk.subarray(zStart)).toString('latin1')
      } catch {
        /* stream non-zlib → ignoré */
      }
    }
    idx = e + 9
  }
  let out = ''
  // Arrays TJ : [ <hex> kern <hex> ... ] TJ — UNIQUEMENT les opérandes strings ;
  // les nombres entre eux sont du kerning (jamais décodés)
  const tjArrayRe = /\[([^\]]*)\]\s*TJ/g
  let m: RegExpExecArray | null
  while ((m = tjArrayRe.exec(inflated)) !== null) {
    const tokRe = /<([0-9A-Fa-f\s]*)>|\((?:\\.|[^\\)])*\)/g
    let t: RegExpExecArray | null
    while ((t = tokRe.exec(m[1])) !== null) {
      if (t[0][0] === '<') {
        const hex = t[1].replace(/\s+/g, '')
        for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16))
      } else {
        out += t[0].slice(1, -1).replace(/\\([()\\])/g, '$1')
      }
    }
  }
  // Tj autonomes (hex ou littéral)
  const hexTjRe = /<([0-9A-Fa-f\s]*)>\s*Tj/g
  while ((m = hexTjRe.exec(inflated)) !== null) {
    const hex = m[1].replace(/\s+/g, '')
    for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16))
  }
  const litTjRe = /\((?:\\.|[^\\)])*\)\s*Tj/g
  while ((m = litTjRe.exec(inflated)) !== null) {
    out += m[0].replace(/\s*Tj$/, '').slice(1, -1).replace(/\\([()\\])/g, '$1')
  }
  return out
}

/** Saisie dans l'éditeur TipTap lazy : texte + insertion variable via picker. */
async function editNotesWithVariable(
  page: import('@playwright/test').Page,
  testId: string,
  before: string,
  variable: string,
  after: string,
) {
  await page.click(`[data-hpp-notes-edit="${testId}"]`)
  const editor = page.locator(`[data-hpp-rich-editor="${testId}"] [contenteditable]`)
  await editor.waitFor({ state: 'visible', timeout: 30000 })
  await editor.click()
  await page.keyboard.type(before, { delay: 15 })
  if (variable) {
    await page.click(`[data-hpp-rich-editor="${testId}"] [aria-label="Insérer une variable"]`)
    const item = page.locator('[role="menuitem"]').filter({ hasText: variable }).first()
    await item.waitFor({ state: 'visible', timeout: 10000 })
    await item.click()
    // Race anti-flakiness : attendre la fermeture du menu AVANT de retaper —
    // sinon les frappes immédiates sont avalées pendant le démontage du popover.
    await page.locator('[role="menu"]').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(150)
  }
  if (after) {
    await editor.focus()
    await page.keyboard.press('End')
    await page.keyboard.type(after, { delay: 15 })
  }
  await page.click(`[data-hpp-notes-save="${testId}"]`)
  // retour au mode affichage (bouton Modifier re-apparaît)
  await page.locator(`[data-hpp-notes-edit="${testId}"]`).waitFor({ state: 'visible', timeout: 20000 })
}

test.describe('8E — éditeur riche + variables + sanitization', () => {
  test.setTimeout(240000) // premier rendu PDF froid en dev ≈ 20-60 s

  test('8E.1 — notes devis éditées (UI TipTap) + {{client.name}} → PDF nom résolu', async ({ page, request }) => {
    await loginStaff(page)
    const client = await request.post('/api/gestion/clients', { data: { name: `Client 8E ${Date.now()}`, email: `client8e-${Date.now()}@hpph.net`, status: 'ACTIVE' } })
    expect(client.ok()).toBeTruthy()
    const clientId = ((await client.json()) as { id: string }).id

    const quote = await request.post('/api/gestion/quotes', {
      data: { clientId, lines: [{ description: 'Fret express 8E', quantity: 1, unitPrice: 250 }] },
    })
    expect(quote.status()).toBe(201)
    const quoteId = ((await quote.json()) as { quote: { id: string } }).quote.id

    // Édition UI : TipTap + insertion variable via picker
    await page.goto(`/gestion/quotes/${quoteId}`)
    await page.waitForSelector('[data-hpp-rich-notes="quote-notes"]')
    await editNotesWithVariable(page, 'quote-notes', 'Merci ', 'client.name', ' pour votre confiance.')
    // la note affichée contient la variable brute (résolution = PDF uniquement)
    await expect(page.locator('[data-hpp-rich-notes="quote-notes"]')).toContainText('{{client.name}}')

    // Envoi → PDF figé avec variables résolues
    const send = await request.post(`/api/gestion/quotes/${quoteId}/send`)
    expect(send.status()).toBe(200)

    const pdfRes = await request.get(`/api/gestion/quotes/${quoteId}/pdf`)
    expect(pdfRes.status()).toBe(200)
    const text = pdfText(Buffer.from(await pdfRes.body()))
    const name = ((await (await request.get(`/api/gestion/quotes/${quoteId}`)).json()) as { quote: { client: { name: string } } }).quote.client.name
    expect(text).toContain(`Merci ${name} pour votre confiance`)
    expect(text).not.toContain('{{client.name}}')
  })

  test('8E.2 — facture DRAFT + {{invoice.totalFormatted}} → PDF montant résolu', async ({ page, request }) => {
    await loginStaff(page)
    const client = await request.post('/api/gestion/clients', { data: { name: `Client 8E Fact ${Date.now()}`, status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id

    const inv = await request.post('/api/gestion/invoices', {
      data: { clientId, currency: 'USD', lines: [{ description: 'Prestation 8E', quantity: 2, unitPrice: 250 }] }, // total 500
    })
    expect(inv.status()).toBe(201)
    const invoiceId = ((await inv.json()) as { invoice: { id: string } }).invoice.id

    await page.goto(`/gestion/invoices/${invoiceId}`)
    await page.waitForSelector('[data-hpp-rich-notes="invoice-notes"]')
    await editNotesWithVariable(page, 'invoice-notes', 'Montant total : ', 'invoice.totalFormatted', '')

    // Émission → PDF légal figé, variables résolues à l'émission
    const issue = await request.post(`/api/gestion/invoices/${invoiceId}/issue`)
    expect(issue.status()).toBe(200)

    const pdfRes = await request.get(`/api/gestion/invoices/${invoiceId}/pdf`)
    expect(pdfRes.status()).toBe(200)
    const text = pdfText(Buffer.from(await pdfRes.body()))
    expect(text).toContain('Montant total : 500,00 USD')
    expect(text).not.toContain('{{invoice.totalFormatted}}')
  })

  test('8E.3 — injection XSS → stockage sanitizé serveur + DOM sans script', async ({ page, request }) => {
    await loginStaff(page)
    const client = await request.post('/api/gestion/clients', { data: { name: `Client 8E XSS ${Date.now()}`, status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id
    const quote = await request.post('/api/gestion/quotes', {
      data: { clientId, lines: [{ description: 'Fret XSS', quantity: 1, unitPrice: 10 }] },
    })
    const quoteId = ((await quote.json()) as { quote: { id: string } }).quote.id

    // Injection brute via API — le serveur DOIT sanitizer avant stockage
    const patch = await request.patch(`/api/gestion/quotes/${quoteId}`, {
      data: { notesPublic: '<script>alert(1)</script><p><b>Texte sûr</b></p><img src=x onerror=alert(1)><iframe src="https://evil.example"></iframe>' },
    })
    expect(patch.status()).toBe(200)
    const stored = ((await patch.json()) as { quote: { notesPublic: string } }).quote.notesPublic
    expect(stored).not.toContain('<script')
    expect(stored).not.toContain('onerror')
    expect(stored).not.toContain('<iframe')
    expect(stored).toContain('Texte sûr')

    // DOM : aucun script exécutable, le texte sûr s'affiche
    await page.goto(`/gestion/quotes/${quoteId}`)
    await page.waitForSelector('[data-hpp-rich-notes="quote-notes"]')
    await expect(page.locator('[data-hpp-rich-notes="quote-notes"]')).toContainText('Texte sûr')
    const html = await page.content()
    expect(html).not.toContain('alert(1)')
    expect(html).not.toContain('<iframe')
  })

  test('8E.4 — variable inconnue → vide dans le PDF', async ({ page, request }) => {
    await loginStaff(page)
    const client = await request.post('/api/gestion/clients', { data: { name: `Client 8E Unk ${Date.now()}`, status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id
    const quote = await request.post('/api/gestion/quotes', {
      data: { clientId, lines: [{ description: 'Fret inconnu', quantity: 1, unitPrice: 10 }] },
    })
    const quoteId = ((await quote.json()) as { quote: { id: string } }).quote.id

    const patch = await request.patch(`/api/gestion/quotes/${quoteId}`, {
      data: { notesPublic: '<p>Réf : {{unknown.var}} — dossier.</p>' },
    })
    expect(patch.status()).toBe(200)
    // stockage conserve le moustache (résolution = rendu PDF uniquement)
    const stored = ((await patch.json()) as { quote: { notesPublic: string } }).quote.notesPublic
    expect(stored).toContain('{{unknown.var}}')

    const send = await request.post(`/api/gestion/quotes/${quoteId}/send`)
    expect(send.status()).toBe(200)
    const pdfRes = await request.get(`/api/gestion/quotes/${quoteId}/pdf`)
    const text = pdfText(Buffer.from(await pdfRes.body()))
    expect(text).not.toContain('{{unknown.var}}')
    expect(text).toContain('dossier')
  })
})
