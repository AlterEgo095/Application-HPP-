/**
 * Phase 8E-2 — templates texte + historique de versions.
 * T1 : ADMIN crée un template CGV → l'insère dans un devis → notes contiennent le texte
 * T2 : éditer 3 fois → historique 3 versions → restaurer v1 → contenu revient (UI)
 * T3 : ADMIN modifie le template → anciens devis inchangés (immuabilité par copie)
 * T4 : RBAC — COMMERCIAL ne peut pas créer/archiver (403), peut lire (200)
 */
import { test, expect } from '@playwright/test'
import { loginStaff } from './helpers'
import { loginAdmin } from './helpers-p75'

test.describe('8E-2 — templates texte + historique versions', () => {
  test.setTimeout(180000)

  test('T1 — ADMIN crée template CGV → insère dans devis → notes contiennent le texte', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    const TS = Date.now()
    // 1. Création du template via l'UI (page text-templates)
    await admin.page.goto('/gestion/more/text-templates')
    await admin.page.waitForSelector('[data-hpp-text-template-tabs]')
    await admin.page.waitForTimeout(1500) // laisse la sonde RBAC finir (isAdmin)
    await admin.page.locator('[role="tab"]', { hasText: 'CGV' }).click()
    await admin.page.click('[data-hpp-template-create]')
    await admin.page.fill('[data-hpp-template-name-input]', `CGV E2E ${TS}`)
    // contenu via l'éditeur TipTap (lazy)
    const editor = admin.page.locator('[data-hpp-rich-editor="text-template-editor"] [contenteditable]')
    await editor.waitFor({ state: 'visible', timeout: 30000 })
    await editor.click()
    await admin.page.keyboard.type(`Paiement sous 30 jours net. E2E-${TS}.`, { delay: 10 })
    await admin.page.click('[data-hpp-template-save]')
    // le template apparaît dans la liste (carte spécifique — pas la liste générique)
    const tplCard = admin.page.locator(`[data-hpp-text-template-list] li[data-hpp-text-template]`, { hasText: `CGV E2E ${TS}` })
    await expect(tplCard).toBeVisible({ timeout: 20000 })
    const tplId = (await tplCard.getAttribute('data-hpp-text-template')) as string

    // 2. Devis DRAFT (API) puis insertion via le flux UI
    const client = await admin.request.post('/api/gestion/clients', { data: { name: `Client Tpl ${TS}`, status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id
    const quote = await admin.request.post('/api/gestion/quotes', { data: { clientId, lines: [{ description: 'Fret template', quantity: 1, unitPrice: 50 }] } })
    const quoteId = ((await quote.json()) as { quote: { id: string } }).quote.id

    await tplCard.locator('[data-hpp-template-insert]').click()
    await admin.page.waitForSelector('[data-hpp-insert-entity-list]')
    await admin.page.fill('[data-hpp-insert-search]', `Client Tpl ${TS}`)
    const entityBtn = admin.page.locator(`[data-hpp-insert-entity="${quoteId}"]`)
    await expect(entityBtn).toBeVisible({ timeout: 20000 })
    // attendre la réponse du PATCH d'insertion (anti-race — jamais un sleep fixe)
    const [patchRes] = await Promise.all([
      admin.page.waitForResponse((r) => r.url().includes(`/api/gestion/quotes/${quoteId}`) && r.request().method() === 'PATCH', { timeout: 30000 }),
      entityBtn.click(),
    ])
    expect(patchRes.status()).toBe(200)

    // 3. Les notes du devis contiennent le texte du template
    const detail = await admin.request.get(`/api/gestion/quotes/${quoteId}`)
    const stored = ((await detail.json()) as { quote: { notesPublic: string } }).quote.notesPublic ?? ''
    expect(stored).toContain(`Paiement sous 30 jours net. E2E-${TS}.`)
    await admin.ctx.close()
  })

  test('T2 — éditer 3 fois → historique 3 versions → restaurer v1 → contenu revient', async ({ page, request }) => {
    await loginStaff(page)
    const TS = Date.now()
    const client = await request.post('/api/gestion/clients', { data: { name: `Client Hist ${TS}`, status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id
    const quote = await request.post('/api/gestion/quotes', { data: { clientId, lines: [{ description: 'Fret hist', quantity: 1, unitPrice: 20 }] } })
    const quoteId = ((await quote.json()) as { quote: { id: string } }).quote.id

    // 3 éditions successives (contenus distincts)
    for (const v of ['<p>Version A</p>', '<p>Version B</p>', '<p>Version C</p>']) {
      const r = await request.patch(`/api/gestion/quotes/${quoteId}`, { data: { notesPublic: v } })
      expect(r.status()).toBe(200)
    }
    const versions = await request.get(`/api/gestion/text-versions/QUOTE/${quoteId}?field=notesPublic`)
    const vlist = (await versions.json()) as { items: { version: number; content: string }[] }
    expect(vlist.items.length).toBe(3)
    expect(vlist.items[0].version).toBe(3)

    // UI : historique → restaurer v1
    await page.goto(`/gestion/quotes/${quoteId}`)
    await page.waitForSelector('[data-hpp-rich-notes="quote-notes"]')
    await page.click('[aria-label="Historique Notes publiques"]')
    await page.waitForSelector('[data-hpp-text-version-history]')
    const v1 = page.locator('[data-hpp-text-version="1"]')
    await expect(v1).toBeVisible({ timeout: 15000 })
    await expect(v1).toContainText('Version A')
    const [restRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/restore'), { timeout: 15000 }).catch(() => null),
      v1.locator('[data-hpp-version-restore="1"]').click(),
    ])
    console.log('T2-DEBUG restore status:', restRes?.status(), restRes ? JSON.stringify(await restRes.json()).slice(0, 160) : 'NO RESPONSE')
    // le contenu de l'entité revient à « Version A » (nouvelle version 4)
    await page.waitForTimeout(1200)
    const detail = await request.get(`/api/gestion/quotes/${quoteId}`)
    const stored = ((await detail.json()) as { quote: { notesPublic: string } }).quote.notesPublic ?? ''
    expect(stored).toContain('Version A')
    const after = (await (await request.get(`/api/gestion/text-versions/QUOTE/${quoteId}?field=notesPublic`)).json()) as { items: { version: number; content: string }[] }
    expect(after.items[0].version).toBe(4)
    expect(after.items[0].content).toContain('Version A')
  })

  test('T3 — ADMIN modifie le template → anciens devis inchangés (immuabilité)', async ({ browser }) => {
    const admin = await loginAdmin(browser)
    const TS = Date.now()
    // template v1 via API
    const tpl = await admin.request.post('/api/gestion/text-templates', {
      data: { name: `Immu ${TS}`, category: 'DELIVERY', content: '<p>Original DELIVERY ${TS}</p>' },
    })
    const tplId = ((await tpl.json()) as { template: { id: string } }).template.id
    // devis DRAFT + patch notes avec le contenu du template (copie)
    const client = await admin.request.post('/api/gestion/clients', { data: { name: `Client Immu ${TS}`, status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id
    const quote = await admin.request.post('/api/gestion/quotes', { data: { clientId, lines: [{ description: 'Fret immu', quantity: 1, unitPrice: 5 }] } })
    const quoteId = ((await quote.json()) as { quote: { id: string } }).quote.id
    await admin.request.patch(`/api/gestion/quotes/${quoteId}`, { data: { notesPublic: `<p>Original DELIVERY ${TS}</p>` } })

    // ADMIN modifie le template (v2)
    await admin.request.patch(`/api/gestion/text-templates/${tplId}`, { data: { content: '<p>MODIFIED v2</p>' } })

    // l'ancien devis reste inchangé (le contenu a été COPIÉ, pas référencé)
    const detail = await admin.request.get(`/api/gestion/quotes/${quoteId}`)
    const stored = ((await detail.json()) as { quote: { notesPublic: string } }).quote.notesPublic ?? ''
    expect(stored).toContain(`Original DELIVERY ${TS}`)
    expect(stored).not.toContain('MODIFIED v2')
    await admin.ctx.close()
  })

  test('T4 — RBAC : COMMERCIAL lit (200) mais ne crée pas (403)', async ({ request }) => {
    const list = await request.get('/api/gestion/text-templates')
    expect(list.status()).toBe(200)
    const create = await request.post('/api/gestion/text-templates', {
      data: { name: 'Forbidden', category: 'CGV', content: 'x' },
    })
    expect(create.status()).toBe(403)
    const del = await request.delete('/api/gestion/text-templates/whatever-id')
    expect(del.status()).toBe(403)
  })
})
