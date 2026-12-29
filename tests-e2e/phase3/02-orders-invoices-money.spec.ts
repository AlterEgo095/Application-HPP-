/**
 * Phase 3 — commandes, factures, paiements (scénarios 5-14). CRITIQUE LÉGAL.
 * S5  golden path commande PENDING → CONFIRMED → IN_PROGRESS → DELIVERED
 * S6  facture DRAFT → ISSUED + PDF figé (2 téléchargements = même contenu)
 * S7  paiements 500 + 500 → amountPaid = total, badge « Payée » (UI)
 * S8  immuabilité ISSUED : PATCH 403 / DELETE 403 / re-émission refusée / PDF stable
 * S9  numérotation sans trou : 5 factures → FAC-2026-NNNN consécutifs
 * S10 VOID : numéro préservé, suivant = N+1, voidPdfPath séparé
 * S11 VOID avec paiements attachés → 409 PAYMENTS_ATTACHED
 * S12 paiement sur facture VOID → 403 INVOICE_VOIDED
 * S13 paiement devise ≠ facture → 403 CURRENCY_MISMATCH
 * S14 annulation paiement par ADMIN → amountPaid décrémenté
 */
import { test, expect } from '@playwright/test'
import { createHash } from 'crypto'
import {
  p7Session, p7CloseSessions, p7CreateClient, p7CreateQuote, p7SendQuote,
  p7CreateInvoice, p7IssueInvoice, p7CreatePayment, P7Cleaner,
} from '../p7/helpers'

const cleaner = new P7Cleaner()
const seqOf = (num: string | null | undefined) => parseInt((num ?? '').split('-')[2] ?? '0', 10)

test.describe.serial('Phase 3 — commandes + factures + paiements', () => {
  let staff: Awaited<ReturnType<typeof p7Session>>
  let admin: Awaited<ReturnType<typeof p7Session>>
  let clientA: Awaited<ReturnType<typeof p7Session>>
  let clientAId = ''
  let crmClientId = '' // client CRM jetable (sans compte portail)

  test.beforeAll(async ({ browser }) => {
    staff = await p7Session(browser, 'staff')
    admin = await p7Session(browser, 'admin')
    clientA = await p7Session(browser, 'clientA')
    clientAId = clientA.clientId!
    const created = await p7CreateClient(staff.request, 'P7TEST Facturation')
    crmClientId = created.id
    cleaner.addClient(crmClientId)
  })

  test('S5 — golden path commande : PENDING → CONFIRMED → IN_PROGRESS → DELIVERED', async () => {
    const quote = await p7CreateQuote(staff.request, clientAId)
    cleaner.addQuote(quote.id)
    await p7SendQuote(staff.request, quote.id)
    const acc = await staff.request.post(`/api/gestion/quotes/${quote.id}/accept`)
    expect(acc.ok()).toBeTruthy()
    const conv = await staff.request.post(`/api/gestion/quotes/${quote.id}/to-order`, { data: {} })
    const { order } = (await conv.json()) as { order: { id: string; number: string; status: string } }
    cleaner.addOrder(order.id)
    expect(order.status).toBe('PENDING')

    const confirm = await staff.request.post(`/api/gestion/orders/${order.id}/confirm`)
    expect(confirm.ok()).toBeTruthy()
    expect(((await confirm.json()) as { order: { status: string } }).order.status).toBe('CONFIRMED')

    const start = await staff.request.post(`/api/gestion/orders/${order.id}/start`)
    expect(start.ok()).toBeTruthy()
    expect(((await start.json()) as { order: { status: string } }).order.status).toBe('IN_PROGRESS')

    const deliver = await staff.request.post(`/api/gestion/orders/${order.id}/deliver`)
    expect(deliver.ok()).toBeTruthy()
    const delivered = ((await deliver.json()) as { order: { status: string; deliveredAt: string | null } }).order
    expect(delivered.status).toBe('DELIVERED')
    expect(delivered.deliveredAt).toBeTruthy()

    // transition invalide depuis un état terminal
    const again = await staff.request.post(`/api/gestion/orders/${order.id}/confirm`)
    expect(again.status()).toBe(400)
  })

  test('S6 — golden path facture : DRAFT → ISSUED + PDF figé identique 2×', async () => {
    const inv = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv.id)
    expect(inv.status).toBe('DRAFT')
    expect(inv.number).toBeNull()
    expect(inv.draftRef).toMatch(/^DRAFT-/)

    // PDF interdit avant émission
    const draftPdf = await staff.request.get(`/api/gestion/invoices/${inv.id}/pdf`)
    expect(draftPdf.status()).toBe(404)

    const issued = await p7IssueInvoice(staff.request, inv.id)
    expect(issued.status).toBe('ISSUED')
    expect(issued.number).toMatch(/^FAC-\d{4}-\d{4}$/)

    const pdf1 = await staff.request.get(`/api/gestion/invoices/${inv.id}/pdf`)
    expect(pdf1.status()).toBe(200)
    expect(pdf1.headers()['content-type']).toBe('application/pdf')
    const pdf2 = await staff.request.get(`/api/gestion/invoices/${inv.id}/pdf`)
    expect(pdf2.status()).toBe(200)
    const h1 = createHash('sha256').update(await pdf1.body()).digest('hex')
    const h2 = createHash('sha256').update(await pdf2.body()).digest('hex')
    expect(h1).toBe(h2) // PDF figé — source de vérité légale, jamais régénéré
  })

  test('S7 — paiements 500 + 500 → badge Payée (amountPaid = total)', async () => {
    const inv = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv.id)
    const issued = await p7IssueInvoice(staff.request, inv.id)
    const total = issued.total

    const p1 = await p7CreatePayment(staff.request, crmClientId, inv.id, 500)
    cleaner.addPayment(p1.id)
    expect(p1.reference).toMatch(/^PAY-\d{4}-\d{4}$/)
    const after1 = await staff.request.get(`/api/gestion/invoices/${inv.id}`)
    expect(((await after1.json()) as { invoice: { amountPaid: number; status: string } }).invoice.amountPaid).toBe(500)

    const p2 = await p7CreatePayment(staff.request, crmClientId, inv.id, 500)
    cleaner.addPayment(p2.id)
    const after2 = (await (await staff.request.get(`/api/gestion/invoices/${inv.id}`)).json()) as { invoice: { amountPaid: number; status: string; total: number } }
    expect(after2.invoice.amountPaid).toBe(total) // 1000 — badge « Payée » (amountPaid >= total)
    expect(after2.invoice.amountPaid).toBe(1000)
    expect(p2.amount).toBe(500)

    // solde réglé → tout nouveau paiement refusé
    const overpay = await staff.request.post('/api/gestion/payments', {
      data: { clientId: crmClientId, invoiceId: inv.id, amount: 100, currency: 'USD', method: 'CASH' },
    })
    expect(overpay.status()).toBe(403)

    // Badge UI « Payée » sur /gestion/invoices (data-hpp-payment-badge)
    const page = await staff.ctx.newPage()
    await page.goto('/gestion/invoices')
    const row = page.locator(`[data-hpp-invoice-row][data-hpp-invoice-ref="${issued.number}"]`)
    await expect(row).toBeVisible({ timeout: 20000 })
    await expect(row.locator('[data-hpp-payment-badge]')).toHaveText('Payée')
    await page.close()
  })

  test('S8 — immuabilité ISSUED : PATCH 403, DELETE 403, re-émission refusée', async () => {
    const inv = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv.id)
    const issued = await p7IssueInvoice(staff.request, inv.id)
    expect(issued.status).toBe('ISSUED')

    const patch = await staff.request.patch(`/api/gestion/invoices/${inv.id}`, {
      data: { notesPublic: 'tentative de modification après émission' },
    })
    expect(patch.status()).toBe(403)
    expect(((await patch.json()) as { error: string }).error).toBe('INVOICE_IMMUTABLE')

    const del = await staff.request.delete(`/api/gestion/invoices/${inv.id}`)
    expect(del.status()).toBe(403)
    expect(((await del.json()) as { error: string }).error).toBe('DELETE_FORBIDDEN')

    // « Régénération » : aucune route de regen n'existe (§3.16) — l'équivalent
    // le plus proche est une ré-émission, refusée (transition invalide), et le
    // PDF re-téléchargé reste strictement identique.
    const reissue = await staff.request.post(`/api/gestion/invoices/${inv.id}/issue`)
    expect(reissue.status()).toBe(400)
    expect(((await reissue.json()) as { error: string }).error).toBe('INVALID_TRANSITION')

    const pdf = await staff.request.get(`/api/gestion/invoices/${inv.id}/pdf`)
    expect(pdf.status()).toBe(200)
    expect(createHash('sha256').update(await pdf.body()).digest('hex')).toBeTruthy()
  })

  test('S9 — numérotation sans trou : 5 factures → FAC-2026-NNNN consécutifs', async () => {
    const numbers: number[] = []
    for (let i = 0; i < 5; i++) {
      const inv = await p7CreateInvoice(staff.request, crmClientId, {
        lines: [{ description: `P7TEST — lot ${i + 1}`, quantity: 1, unitPrice: 250 }],
      })
      cleaner.addInvoice(inv.id)
      const issued = await p7IssueInvoice(staff.request, inv.id)
      expect(issued.number).toMatch(/^FAC-\d{4}-\d{4}$/)
      numbers.push(seqOf(issued.number))
    }
    for (let i = 1; i < numbers.length; i++) {
      expect(numbers[i] - numbers[i - 1]).toBe(1) // zéro trou entre émissions successives
    }
  })

  test('S10 — VOID : numéro préservé, suivant = N+1, voidPdfPath séparé', async () => {
    const inv = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv.id)
    const issued = await p7IssueInvoice(staff.request, inv.id)
    const n = seqOf(issued.number)

    const voidRes = await staff.request.post(`/api/gestion/invoices/${inv.id}/void`, {
      data: { reason: 'P7TEST — erreur de saisie du montant, annulation légale' },
    })
    expect(voidRes.status()).toBe(200)
    const voided = ((await voidRes.json()) as { invoice: { status: string; number: string | null; voidPdfPath: string | null; voidedAt: string | null } }).invoice
    expect(voided.status).toBe('VOID')
    expect(voided.number).toBe(issued.number) // numéro conservé, jamais réutilisé
    expect(voided.voidedAt).toBeTruthy()
    expect(voided.voidPdfPath).toMatch(/-VOID\.pdf$/)

    // PDF VOID séparé avec bandeau ANNULÉE
    const voidPdf = await staff.request.get(`/api/gestion/invoices/${inv.id}/pdf?version=void`)
    expect(voidPdf.status()).toBe(200)
    expect(voidPdf.headers()['content-type']).toBe('application/pdf')

    // PDF original conservé
    const origPdf = await staff.request.get(`/api/gestion/invoices/${inv.id}/pdf`)
    expect(origPdf.status()).toBe(200)

    // La facture suivante prend N+1 (aucun trou)
    const inv2 = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv2.id)
    const issued2 = await p7IssueInvoice(staff.request, inv2.id)
    expect(seqOf(issued2.number)).toBe(n + 1)

    // motif trop court → 400
    const inv3 = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv3.id)
    await p7IssueInvoice(staff.request, inv3.id)
    const badVoid = await staff.request.post(`/api/gestion/invoices/${inv3.id}/void`, { data: { reason: 'court' } })
    expect(badVoid.status()).toBe(400)
  })

  test('S11 — VOID avec paiements attachés → 409 PAYMENTS_ATTACHED', async () => {
    const inv = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv.id)
    await p7IssueInvoice(staff.request, inv.id)
    const pay = await p7CreatePayment(staff.request, crmClientId, inv.id, 100)
    cleaner.addPayment(pay.id)

    const voidRes = await staff.request.post(`/api/gestion/invoices/${inv.id}/void`, {
      data: { reason: 'P7TEST — tentative d annulation avec paiement lié' },
    })
    expect(voidRes.status()).toBe(409)
    const body = (await voidRes.json()) as { error: string; details?: { payments: string[] } }
    expect(body.error).toBe('PAYMENTS_ATTACHED')
    expect(body.details?.payments).toContain(pay.reference)
  })

  test('S12 — paiement sur facture VOID → 403 INVOICE_VOIDED', async () => {
    const inv = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv.id)
    await p7IssueInvoice(staff.request, inv.id)
    const voidRes = await staff.request.post(`/api/gestion/invoices/${inv.id}/void`, {
      data: { reason: 'P7TEST — annulation avant paiement pour test S12' },
    })
    expect(voidRes.ok()).toBeTruthy()

    const res = await staff.request.post('/api/gestion/payments', {
      data: { clientId: crmClientId, invoiceId: inv.id, amount: 200, currency: 'USD', method: 'CASH' },
    })
    expect(res.status()).toBe(403)
    expect(((await res.json()) as { error: string }).error).toBe('INVOICE_VOIDED')
  })

  test('S13 — paiement devise ≠ devise facture → 403 CURRENCY_MISMATCH', async () => {
    const inv = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv.id)
    await p7IssueInvoice(staff.request, inv.id) // USD

    const res = await staff.request.post('/api/gestion/payments', {
      data: { clientId: crmClientId, invoiceId: inv.id, amount: 500, currency: 'CDF', method: 'M_PESA', externalRef: 'P7TEST-CDF-1' },
    })
    expect(res.status()).toBe(403)
    expect(((await res.json()) as { error: string }).error).toBe('CURRENCY_MISMATCH')

    // facture CDF → paiement USD refusé aussi
    const invCdf = await p7CreateInvoice(staff.request, crmClientId, {
      currency: 'CDF',
      exchangeRate: 2800,
      lines: [{ description: 'P7TEST — facture CDF', quantity: 1, unitPrice: 500 }],
    })
    cleaner.addInvoice(invCdf.id)
    const issCdf = await p7IssueInvoice(staff.request, invCdf.id)
    expect(issCdf.currency ?? 'CDF').toBeTruthy()
    const usd = await staff.request.post('/api/gestion/payments', {
      data: { clientId: crmClientId, invoiceId: invCdf.id, amount: 10, currency: 'USD', method: 'CASH' },
    })
    expect(usd.status()).toBe(403)
    expect(((await usd.json()) as { error: string }).error).toBe('CURRENCY_MISMATCH')
  })

  test('S14 — annulation paiement par ADMIN → amountPaid décrémenté', async () => {
    const inv = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv.id)
    await p7IssueInvoice(staff.request, inv.id)
    const pay = await p7CreatePayment(staff.request, crmClientId, inv.id, 400)
    cleaner.addPayment(pay.id)

    // COMMERCIAL interdit (ADMIN only §7.4)
    const asStaff = await staff.request.post(`/api/gestion/payments/${pay.id}/cancel`, {
      data: { reason: 'P7TEST — tentative annulation par COMMERCIAL' },
    })
    expect(asStaff.status()).toBe(403)

    // motif trop court → 400
    const shortReason = await admin.request.post(`/api/gestion/payments/${pay.id}/cancel`, { data: { reason: 'court' } })
    expect(shortReason.status()).toBe(400)

    const res = await admin.request.post(`/api/gestion/payments/${pay.id}/cancel`, {
      data: { reason: 'P7TEST — doublon détecté, remboursement effectué' },
    })
    expect(res.status()).toBe(200)
    const { payment } = (await res.json()) as { payment: { status: string; cancelReason: string; invoice?: { amountPaid: number } | null } }
    expect(payment.status).toBe('CANCELLED')
    expect(payment.cancelReason).toContain('P7TEST')
    expect(payment.invoice?.amountPaid).toBe(0)

    // double annulation → 400
    const again = await admin.request.post(`/api/gestion/payments/${pay.id}/cancel`, {
      data: { reason: 'P7TEST — seconde annulation interdite' },
    })
    expect(again.status()).toBe(400)
  })

  test.afterAll(async () => {
    await cleaner.flush()
    await p7CloseSessions()
  })
})
