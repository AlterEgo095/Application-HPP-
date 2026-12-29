/**
 * Phase 8E-3 — bouton « Corriger avec IA » dans l'éditeur riche.
 * IA1 : texte tapé → clic Corriger → le texte est remplacé par la version corrigée
 *       (voie IA in-house réelle — z-ai-web-dev-sdk vérifié fonctionnel).
 * IA2 : fallback rule-based → toast « Corrigé (mode basique) » — réponse API simulée
 *       via page.route (le service réel est couvert par les tests Vitest mockés).
 * IA3 : rate limit 429 → toast limite atteinte (réponse simulée).
 */
import { test, expect } from '@playwright/test'
import { loginStaff } from './helpers'

/** Ouvre l'éditeur notes d'un devis DRAFT et tape un texte. */
async function openEditorAndType(page: import('@playwright/test').Page, quoteId: string, text: string) {
  await page.goto(`/gestion/quotes/${quoteId}`)
  await page.waitForSelector('[data-hpp-rich-notes="quote-notes"]')
  await page.click('[data-hpp-notes-edit="quote-notes"]')
  const editor = page.locator('[data-hpp-rich-editor="quote-notes"] [contenteditable]')
  await editor.waitFor({ state: 'visible', timeout: 30000 })
  await editor.click()
  await page.keyboard.type(text, { delay: 10 })
  return editor
}

test.describe('8E-3 — IA correction', () => {
  test.setTimeout(120000)

  test('IA1 — bouton Corriger → texte remplacé par la correction (IA réelle)', async ({ page, request }) => {
    const TS = Date.now()
    const client = await request.post('/api/gestion/clients', { data: { name: `Client AI ${TS}`, status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id
    const quote = await request.post('/api/gestion/quotes', { data: { clientId, lines: [{ description: 'Fret AI', quantity: 1, unitPrice: 10 }] } })
    const quoteId = ((await quote.json()) as { quote: { id: string } }).quote.id

    const editor = await openEditorAndType(page, quoteId, 'bonjour, le livraison serai possible demain?')

    // clic Corriger → attente réponse API + toast
    const [aiRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/gestion/ai/correct'), { timeout: 60000 }),
      page.click('[data-hpp-ai-correct]'),
    ])
    expect(aiRes.status()).toBe(200)
    const body = (await aiRes.json()) as { corrected: string; fallbackUsed: boolean; iaAvailable: boolean }
    // voie IA réelle : disponible, sans fallback, texte modifié (assertions structurelles —
    // le wording exact d'un LLM vivant n'est pas déterministe)
    expect(body.iaAvailable).toBe(true)
    expect(body.fallbackUsed).toBe(false)
    expect(body.corrected.trim().length).toBeGreaterThan(0)
    expect(body.corrected).not.toBe('bonjour, le livraison serai possible demain?')
    expect(body.corrected.toLowerCase()).not.toContain('le livraison serai')

    // l'éditeur affiche la correction (la faute initiale a disparu)
    await expect(editor).not.toContainText('le livraison serai possible', { timeout: 15000 })

    // enregistrement → le serveur stocke le HTML corrigé (≠ faute initiale)
    await page.click('[data-hpp-notes-save="quote-notes"]')
    await page.locator('[data-hpp-notes-edit="quote-notes"]').waitFor({ state: 'visible', timeout: 20000 })
    const detail = await request.get(`/api/gestion/quotes/${quoteId}`)
    const stored = ((await detail.json()) as { quote: { notesPublic: string } }).quote.notesPublic ?? ''
    expect(stored.toLowerCase()).not.toContain('le livraison serai possible')
    expect(stored.length).toBeGreaterThan(10)
  })

  test('IA2 — fallback rule-based → toast « Corrigé (mode basique) »', async ({ page, request }) => {
    const TS = Date.now()
    const client = await request.post('/api/gestion/clients', { data: { name: `Client AI fb ${TS}`, status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id
    const quote = await request.post('/api/gestion/quotes', { data: { clientId, lines: [{ description: 'Fret fb', quantity: 1, unitPrice: 10 }] } })
    const quoteId = ((await quote.json()) as { quote: { id: string } }).quote.id

    // simulation : la voie IA est KO → le service renvoie le fallback rule-based
    await page.route('**/api/gestion/ai/correct', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, corrected: 'Bonjour, la livraison est confirmee.', changes: 2, fallbackUsed: true, iaAvailable: false }),
      })
    })

    const editor = await openEditorAndType(page, quoteId, 'texte a corriger')
    await page.click('[data-hpp-ai-correct]')
    // toast transparence « mode basique »
    await expect(page.locator('[data-sonner-toast]')).toContainText('Corrigé (mode basique)', { timeout: 15000 })
    await expect(editor).toContainText('Bonjour, la livraison est confirmee.', { timeout: 15000 })
  })

  test('IA3 — rate limit 429 → toast limite atteinte', async ({ page, request }) => {
    const TS = Date.now()
    const client = await request.post('/api/gestion/clients', { data: { name: `Client AI rl ${TS}`, status: 'ACTIVE' } })
    const clientId = ((await client.json()) as { id: string }).id
    const quote = await request.post('/api/gestion/quotes', { data: { clientId, lines: [{ description: 'Fret rl', quantity: 1, unitPrice: 10 }] } })
    const quoteId = ((await quote.json()) as { quote: { id: string } }).quote.id

    await page.route('**/api/gestion/ai/correct', async (route) => {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'RATE_LIMITED', message: 'Limite de 10 corrections/minute atteinte' }),
      })
    })

    await openEditorAndType(page, quoteId, 'texte rate limit')
    await page.click('[data-hpp-ai-correct]')
    await expect(page.locator('[data-sonner-toast]')).toContainText('Limite de 10 corrections/minute', { timeout: 15000 })
    // le texte n'est PAS remplacé
    const editor = page.locator('[data-hpp-rich-editor="quote-notes"] [contenteditable]')
    await expect(editor).toContainText('texte rate limit')
  })
})
