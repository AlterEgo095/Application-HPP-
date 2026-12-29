/**
 * Scénario 2 — Déduplication (§9.2) : 2 demandes même email → 1re convertie
 * → 2e proposée fusion → fusion → 1 seul Client.
 */
import { test, expect } from '@playwright/test'
import { loginStaff, authedRequest } from './helpers'

const STAMP = Date.now()
const EMAIL = `dedupe-${STAMP}@example.com`

async function submitQuoteRequest(email: string, name: string, phone: string) {
  const res = await fetch('http://localhost:3000/api/public/quote-request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, contact: phone, email, service: "FRET_MARITIME", message: "test dedupe", consent: true }),
  })
  return res
}

test.describe('Déduplication', () => {
  test('2.1 doublon détecté à la création + conversion proposée fusion', async ({ page, request }) => {
    await authedRequest(request)
    const r1 = await submitQuoteRequest(EMAIL, `Dedupe A ${STAMP}`, '+243991111001')
    expect(r1.status).toBe(200)
    const r2 = await submitQuoteRequest(EMAIL, `Dedupe B ${STAMP}`, '+243991111001')
    expect(r2.status).toBe(200)
    const b2 = await r2.json()
    // La 2e demande pointe vers la 1re (computeDuplicateOf) — interdit 17.
    expect(b2.duplicateOfId).toBeTruthy()

    await loginStaff(page)
    // Conversion de la 1re (création) via API
    const list = await request.get(`/api/gestion/pipeline?status=NEW`).then(async (r) => r.json())
    const col = list.columns.find((c: { status: string }) => c.status === 'NEW')
    const first = col.items.find((i: { email?: string | null }) => i.email === EMAIL)
    expect(first).toBeTruthy()
    const conv = await request.post(`/api/gestion/pipeline/${first.id}/convert`, { data: { mode: 'create', reason: 'premier lead' } })
    expect(conv.ok()).toBe(true)
    const convBody = await conv.json()
    const clientId = convBody.clientId

    // La 2e : conversion mode merge vers le même client
    const second = col.items.find((i: { email?: string | null; id: string }) => i.email === EMAIL && i.id !== first.id)
    const m = await request.post(`/api/gestion/pipeline/${second.id}/convert`, {
      data: { mode: 'merge', mergeWithClientId: clientId },
    })
    expect(m.ok()).toBe(true)

    // 1 seul client pour cet email
    const clients = await request.get(`/api/gestion/clients?search=${EMAIL}`).then(async (r) => r.json())
    expect(clients.total).toBe(1)
  })
})
