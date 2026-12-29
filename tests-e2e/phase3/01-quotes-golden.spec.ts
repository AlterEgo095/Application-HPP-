/**
 * Phase 3 — Golden path devis (scénarios 1-4).
 * S1 création → send → PDF figé accessible (200, application/pdf)
 * S2 acceptation via portail client → ACCEPTED
 * S3 refus via portail client + motif → REFUSED + reason
 * S4 conversion devis → commande liée (CMD-*, quoteId)
 * Serial : chaque scénario utilise son propre devis, ordre d'exécution garanti.
 */
import { test, expect } from '@playwright/test'
import {
  p7Session, p7CloseSessions, p7CreateQuote, p7SendQuote, P7Cleaner, CLIENT_A,
} from '../p7/helpers'

const cleaner = new P7Cleaner()

test.describe.serial('Phase 3 — devis golden path', () => {
  let staff: Awaited<ReturnType<typeof p7Session>>
  let clientA: Awaited<ReturnType<typeof p7Session>>
  let clientAId = ''

  test.beforeAll(async ({ browser }) => {
    staff = await p7Session(browser, 'staff')
    clientA = await p7Session(browser, 'clientA')
    clientAId = clientA.clientId!
  })

  test('S1 — création → send → PDF accessible (200, content-type pdf)', async () => {
    const quote = await p7CreateQuote(staff.request, clientAId)
    cleaner.addQuote(quote.id)
    expect(quote.number).toMatch(/^DEV-\d{4}-\d{4}$/)
    expect(quote.total).toBe(500)

    // DRAFT : pas de PDF légal encore
    const draftPdf = await staff.request.get(`/api/gestion/quotes/${quote.id}/pdf`)
    expect(draftPdf.status()).toBe(404)

    await p7SendQuote(staff.request, quote.id)
    const check = await staff.request.get(`/api/gestion/quotes/${quote.id}`)
    const { quote: detail } = (await check.json()) as { quote: { status: string; sentAt: string | null; pdfPath: string | null } }
    expect(detail.status).toBe('SENT')
    expect(detail.sentAt).toBeTruthy()
    expect(detail.pdfPath).toBeTruthy()

    const pdf = await staff.request.get(`/api/gestion/quotes/${quote.id}/pdf`)
    expect(pdf.status()).toBe(200)
    expect(pdf.headers()['content-type']).toBe('application/pdf')
    const buf = await pdf.body()
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-')
  })

  test('S2 — acceptation client portail (statut ACCEPTED via API portail)', async () => {
    const quote = await p7CreateQuote(staff.request, clientAId)
    cleaner.addQuote(quote.id)
    await p7SendQuote(staff.request, quote.id)

    // Le client A voit le devis envoyé dans sa liste portail
    const list = await clientA.request.get('/api/portail/quotes')
    expect(list.status()).toBe(200)
    const { items } = (await list.json()) as { items: { id: string; status: string }[] }
    expect(items.some((q) => q.id === quote.id && q.status === 'SENT')).toBe(true)

    const res = await clientA.request.post(`/api/portail/quotes/${quote.id}/accept`, { data: {} })
    expect(res.status()).toBe(200)
    const { quote: accepted } = (await res.json()) as { quote: { status: string; acceptedAt: string | null } }
    expect(accepted.status).toBe('ACCEPTED')
    expect(accepted.acceptedAt).toBeTruthy()
  })

  test('S3 — refus client + motif (REFUSED + reason enregistré)', async () => {
    const quote = await p7CreateQuote(staff.request, clientAId)
    cleaner.addQuote(quote.id)
    await p7SendQuote(staff.request, quote.id)

    const reason = 'P7TEST — budget dépassé pour ce trimestre'
    const res = await clientA.request.post(`/api/portail/quotes/${quote.id}/refuse`, { data: { reason } })
    expect(res.status()).toBe(200)
    const { quote: refused } = (await res.json()) as { quote: { status: string; refusedReason: string | null; refusedAt: string | null } }
    expect(refused.status).toBe('REFUSED')
    expect(refused.refusedAt).toBeTruthy()
    expect(refused.refusedReason).toBe(reason)

    // Sans motif → 400
    const quote2 = await p7CreateQuote(staff.request, clientAId)
    cleaner.addQuote(quote2.id)
    await p7SendQuote(staff.request, quote2.id)
    const bad = await clientA.request.post(`/api/portail/quotes/${quote2.id}/refuse`, { data: { reason: '' } })
    expect(bad.status()).toBe(400)
  })

  test('S4 — conversion devis ACCEPTED → commande CMD liée', async () => {
    const quote = await p7CreateQuote(staff.request, clientAId)
    cleaner.addQuote(quote.id)
    await p7SendQuote(staff.request, quote.id)
    const acc = await clientA.request.post(`/api/portail/quotes/${quote.id}/accept`, { data: {} })
    expect(acc.ok()).toBeTruthy()

    const conv = await staff.request.post(`/api/gestion/quotes/${quote.id}/to-order`, { data: {} })
    expect(conv.status()).toBe(201)
    const { order } = (await conv.json()) as { order: { id: string; number: string; status: string; quoteId: string | null; clientId: string } }
    cleaner.addOrder(order.id)
    expect(order.number).toMatch(/^CMD-\d{4}-\d{4}$/)
    expect(order.status).toBe('PENDING')
    expect(order.quoteId).toBe(quote.id)
    expect(order.clientId).toBe(clientAId)

    // Refus de convertir un devis non accepté
    const quote2 = await p7CreateQuote(staff.request, clientAId)
    cleaner.addQuote(quote2.id)
    await p7SendQuote(staff.request, quote2.id)
    const refused = await staff.request.post(`/api/gestion/quotes/${quote2.id}/to-order`, { data: {} })
    expect(refused.status()).toBe(403)
    const body = (await refused.json()) as { error: string }
    expect(body.error).toBe('QUOTE_NOT_ACCEPTED')

    // Aucun compte B ne doit voir ces devis
    const clientB = await p7Session(staff.ctx.browser()!, 'clientB')
    const leak = await clientB.request.get(`/api/portail/quotes/${quote.id}`)
    expect(leak.status()).toBe(404)
    expect(CLIENT_A.email).toBeTruthy()
  })

  test.afterAll(async () => {
    await cleaner.flush()
    await p7CloseSessions()
  })
})
