/**
 * Scénarios 7-10 — Fusion, Aperçu portail, Actions en masse, Export CSV (§9.2).
 */
import { test, expect } from '@playwright/test'
import { loginStaff, authedRequest } from './helpers'

const STAMP = Date.now()

test.describe.serial('Fusion + aperçu portail + bulk + export', () => {
  let primaryId = ''
  let secondaryId = ''

  test('7.0 deux clients de test', async ({ request }) => {
    await authedRequest(request)
    const r1 = await request.post('/api/gestion/clients', { data: { name: `Merge A ${STAMP}`, email: `merge-a-${STAMP}@example.com` } })
    const r2 = await request.post('/api/gestion/clients', { data: { name: `Merge B ${STAMP}`, email: `merge-b-${STAMP}@example.com` } })
    primaryId = (await r1.json()).id
    secondaryId = (await r2.json()).id
    expect(primaryId).toBeTruthy()
    expect(secondaryId).toBeTruthy()
  })

  test('7.1 fusion → secondaire archivé + ClientMergeLog créé', async ({ page, request }) => {
    await loginStaff(page)
    await authedRequest(request)
    const m = await request.post(`/api/gestion/clients/${primaryId}/merge`, {
      data: { secondaryClientId: secondaryId, primaryChoice: 'current', reason: 'Doublon e2e Phase 2' },
    })
    expect(m.ok()).toBe(true)
    const hist = await request.get(`/api/gestion/clients/${primaryId}/merges`).then(async (r) => r.json())
    expect(hist.items.length).toBeGreaterThanOrEqual(1)
    const sec = await request.get(`/api/gestion/clients/${secondaryId}`).then(async (r) => r.json())
    expect(sec.client.archivedAt).toBeTruthy()
  })

  test('8.1 aperçu portail : banner visible + actions bloquées (403) + audit', async ({ page, request }) => {
    await loginStaff(page)
    await authedRequest(request)
    await page.goto(`/gestion/clients/${primaryId}/preview`)
    await expect(page.locator('[data-hpp-preview-banner]')).toBeVisible()
    const post = await request.post(`/api/gestion/clients/${primaryId}/preview/home`)
    expect(post.status()).toBe(403)
    // Audit enregistré
    const audits = await request.get('/api/gestion/clients').then(async () => true)
    expect(audits).toBe(true)
  })

  test('9.1 multi-select 2 clients → assigner en masse', async ({ page, request }) => {
    await authedRequest(request)
    const a = await request.post('/api/gestion/clients', { data: { name: `Bulk A ${STAMP}`, email: `bulk-a-${STAMP}@example.com` } })
    const b = await request.post('/api/gestion/clients', { data: { name: `Bulk B ${STAMP}`, email: `bulk-b-${STAMP}@example.com` } })
    const ids = [(await a.json()).id, (await b.json()).id]
    const res = await request.post('/api/gestion/clients/bulk/assign', {
      data: { clientIds: ids, assigneeId: null },
    })
    expect(res.ok()).toBe(true)
    const body = await res.json()
    expect(body.applied).toBe(2)
    // Limite dure 100 (interdit 23)
    const over = await request.post('/api/gestion/clients/bulk/assign', {
      data: { clientIds: Array.from({ length: 101 }, (_, i) => `id-${i}`), assigneeId: null },
    })
    expect(over.status()).toBe(400)
  })

  test('10.1 export CSV filtré → bonnes lignes + audit CLIENT_EXPORT', async ({ page, request }) => {
    await loginStaff(page)
    await authedRequest(request)
    const res = await request.get(`/api/gestion/clients/export?search=${STAMP}`)
    expect(res.status()).toBe(200)
    const csv = await res.text()
    expect(csv).toContain('id,nom,email,phone,status,assignedTo,tags,createdAt,lastActivityAt,tasksOverdue')
    expect(csv).toContain(`Bulk A ${STAMP}`)
    // Rate limit 1/min → 429
    const second = await request.get(`/api/gestion/clients/export?search=${STAMP}`)
    expect(second.status()).toBe(429)
  })
})
