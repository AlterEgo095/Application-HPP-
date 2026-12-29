/**
 * Phase 8G — Specs e2e 23 : fil collaboratif des notes (commentaires + réactions).
 *
 * NoteComments (Sheet, fiche client → onglet Notes → NoteCard) :
 * - [data-testid="note-comments"] panneau, "comment-input" / "comment-send" composer,
 * - thread [data-testid="comment-item-N"] (createdAt asc),
 * - réactions : 5 emojis FIXES [data-testid="reaction-0..4"], toggle idempotent,
 *   état exposé via aria-pressed + aria-label `Réagir avec <emoji> (<count>)`.
 * Données : client + note créés via API COMMERCIAL (test 0) ; commentaire et
 * réactions via UI. Les emojis d'assertion viennent de NOTE_EMOJIS (source de
 * vérité partagée client/service) — jamais codés en dur dans les tests.
 */
import { test, expect, type Page } from '@playwright/test'
import { loginStaff, authedRequest } from './helpers'
import { NOTE_EMOJIS } from '../src/lib/hpp-note-emojis'

const STAMP = Date.now()
const NAME = `Client e2e 8G ${STAMP}`
const EMAIL = `e2e-8g-notes-${STAMP}@example.com`
const NOTE_CONTENT = `Note e2e 8G ${STAMP} — fil collaboratif`
const COMMENT = `Commentaire e2e 8G ${STAMP}`

let clientId = ''
let noteId = ''

/** Ouvre le fil de commentaires de la note de test (fiche → onglet Notes).
 *  NB : le fil démarre VIDE (test 0 l'assure via API) — aucun comment-item ici,
 *  l'assertion du contenu est faite par chaque test après son action. */
async function openComments(page: Page) {
  await loginStaff(page)
  await page.goto(`/gestion/clients/${clientId}`)
  await expect(page.locator('[data-hpp-client-fiche]')).toBeVisible()
  await page.getByRole('tab', { name: /Notes/ }).click()
  const card = page.locator('[data-hpp-note-card]', { hasText: NOTE_CONTENT })
  await expect(card).toBeVisible()
  await card.locator('[data-testid="comments-open"]').click()
  await expect(page.getByTestId('note-comments')).toBeVisible()
}

test.describe.serial('8G Notes collaboratives — commentaires + réactions', () => {
  test('0. préparation client + note via API', async ({ request }) => {
    await authedRequest(request)
    const res = await request.post('/api/gestion/clients', { data: { name: NAME, email: EMAIL } })
    expect(res.status()).toBe(200)
    const body = (await res.json()) as { id: string }
    clientId = body.id
    expect(clientId).toBeTruthy()

    const nres = await request.post(`/api/gestion/clients/${clientId}/notes`, {
      data: { type: 'NOTE', content: NOTE_CONTENT, pinned: false },
    })
    expect(nres.status()).toBe(200)
    noteId = ((await nres.json()) as { id: string }).id
    expect(noteId).toBeTruthy()

    // Sanity : le fil de commentaires répond et démarre vide
    const cres = await request.get(`/api/gestion/notes/${noteId}/comments`)
    expect(cres.status()).toBe(200)
    expect(((await cres.json()) as { total: number }).total).toBe(0)
  })

  test('1. Panneau commentaires visible → publier un commentaire → il apparaît dans le fil', async ({ page }) => {
    await openComments(page)
    await page.getByTestId('comment-input').fill(COMMENT)
    await page.getByTestId('comment-send').click()
    await expect(page.getByTestId('comment-item-0')).toContainText(COMMENT)
    // Le compteur du bouton de la note est mis à jour par le fil (onCountChange)
    await expect(page.locator('[data-hpp-note-card]', { hasText: NOTE_CONTENT }).getByTestId('comments-open')).toContainText('(1)')
  })

  test('2. Réaction emoji → badge réaction visible (count 1, aria-pressed)', async ({ page }) => {
    await openComments(page)
    const r0 = page.locator('[data-testid="comment-item-0"] [data-testid="reaction-0"]')
    // Normalisation idempotente (retry-safe) : si déjà réagi, on retire d'abord
    if ((await r0.getAttribute('aria-pressed')) === 'true') {
      await r0.click()
      await expect(r0).toHaveAttribute('aria-pressed', 'false')
    }
    await r0.click()
    await expect(r0).toHaveAttribute('aria-pressed', 'true')
    await expect(r0).toHaveAttribute('aria-label', `Réagir avec ${NOTE_EMOJIS[0]} (1)`)
  })

  test('3. Toggle de réaction → état cohérent (retire la mienne, ne touche pas les autres)', async ({ page }) => {
    await openComments(page)
    const r2 = page.locator('[data-testid="comment-item-0"] [data-testid="reaction-2"]')
    // Normalisation idempotente (retry-safe) sur un emoji non utilisé au test 2
    if ((await r2.getAttribute('aria-pressed')) === 'true') {
      await r2.click()
      await expect(r2).toHaveAttribute('aria-pressed', 'false')
    }
    // Ajout d'une 2e réaction (emoji différent)
    await r2.click()
    await expect(r2).toHaveAttribute('aria-pressed', 'true')
    await expect(r2).toHaveAttribute('aria-label', `Réagir avec ${NOTE_EMOJIS[2]} (1)`)
    // Toggle : 2e clic sur la même réaction → retire la mienne (compteur 0)
    await r2.click()
    await expect(r2).toHaveAttribute('aria-pressed', 'false')
    await expect(r2).toHaveAttribute('aria-label', `Réagir avec ${NOTE_EMOJIS[2]} (0)`)
    // Cohérence : la réaction 👍 du test 2 n'a pas été affectée par le toggle
    const r0 = page.locator('[data-testid="comment-item-0"] [data-testid="reaction-0"]')
    await expect(r0).toHaveAttribute('aria-pressed', 'true')
    await expect(r0).toHaveAttribute('aria-label', `Réagir avec ${NOTE_EMOJIS[0]} (1)`)
  })
})
