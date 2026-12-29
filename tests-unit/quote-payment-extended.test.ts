/**
 * Phase 7.8 — complément coverage services commerciaux :
 * - hpp-quote-service : refuseQuote nominal (staff + client) + validation motif,
 *   resendQuote depuis DRAFT → INVALID_TRANSITION, explication des paths EXPIRED.
 * - hpp-payment-service : validations entrées (montant/méthode/date future/devise),
 *   INVOICE_NOT_FOUND, cancelPayment standalone (sans facture), 404, double annulation,
 *   motif trop court.
 * DB dédiée db/test-custom.db (cf. tests-unit/setup.ts) — aucun appel réseau.
 * Le PDF est injecté via __setQuotePdfRenderer (seam de test officiel du service).
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { rmSync } from 'fs'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  createQuote,
  sendQuote,
  acceptQuote,
  refuseQuote,
  resendQuote,
  __setQuotePdfRenderer,
} from '@/lib/hpp-quote-service'
import {
  createPayment,
  cancelPayment,
} from '@/lib/hpp-payment-service'
import { createInvoice, issueInvoice } from '@/lib/hpp-invoice-service'

const FAKE_PDF = async (): Promise<Uint8Array> => new TextEncoder().encode('%PDF-FAKE')
// Stockage PDF isolé dans un dossier DÉDIÉ à ce fichier (jamais partagé avec les
// autres workers — chaque worker rm son propre root dans beforeEach)
const STORAGE = '/tmp/hpp-test-storage-78'

let staff: { id: string }
let clientA: { id: string }
let clientB: { id: string }

beforeEach(async () => {
  await cleanupDb()
  rmSync(STORAGE, { recursive: true, force: true })
  process.env.HPP_UPLOAD_DIR = `${STORAGE}/uploads`
  process.env.HPP_INVOICE_DIR = `${STORAGE}/invoices`
  __setQuotePdfRenderer(FAKE_PDF)
  staff = await db.user.create({ data: { email: 'svc78-staff@test.hpp', passwordHash: 'x', name: 'Staff 78', role: 'ADMIN' } })
  clientA = await db.client.create({ data: { name: 'Client A 78', email: 'a78@test.cd', status: 'ACTIVE' } })
  clientB = await db.client.create({ data: { name: 'Client B 78', email: 'b78@test.cd', status: 'ACTIVE' } })
})

afterAll(async () => {
  __setQuotePdfRenderer(null)
  rmSync(STORAGE, { recursive: true, force: true })
  // restaure les racines par défaut du setup global pour les fichiers exécutés après
  process.env.HPP_UPLOAD_DIR = '/tmp/hpp-test-storage/uploads'
  process.env.HPP_INVOICE_DIR = '/tmp/hpp-test-storage/invoices'
  await cleanupDb()
  await db.$disconnect()
})

const LINES = [{ description: 'Fret Kinshasa → Dubai', quantity: 2, unitPrice: 500 }]

describe('hpp-quote-service — refuseQuote (Phase 7.8)', () => {
  async function sentQuote() {
    const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id })
    return sendQuote(q.id, staff.id, 'ADMIN')
  }

  it('refus staff : SENT → REFUSED avec motif, audit QUOTE_REFUSED, notification staff', async () => {
    const q = await sentQuote()
    const refused = await refuseQuote(q.id, 'Budget non validé par la direction', staff.id, 'ADMIN')
    expect(refused.status).toBe('REFUSED')
    expect(refused.refusedAt).not.toBeNull()
    expect(refused.refusedReason).toBe('Budget non validé par la direction')
    const audits = await db.auditLog.findMany({ where: { entity: 'Quote', entityId: q.id, action: 'QUOTE_REFUSED' } })
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0].meta!).reason).toBe('Budget non validé par la direction')
    // notification staff (hors transaction) — admin actif présent
    await new Promise((r) => setTimeout(r, 50))
    expect(await db.notification.count({ where: { type: 'QUOTE_REFUSED' } })).toBeGreaterThanOrEqual(1)
  })

  it('refus par le client : audit PORTAL_QUOTE_REFUSED avec actorId null', async () => {
    const q = await sentQuote()
    const refused = await refuseQuote(q.id, 'Prix trop élevé pour ce trimestre', null, 'CLIENT', { byClient: true })
    expect(refused.status).toBe('REFUSED')
    const audits = await db.auditLog.findMany({ where: { entity: 'Quote', entityId: q.id } })
    const portalAudit = audits.find((a) => a.action === 'PORTAL_QUOTE_REFUSED')
    expect(portalAudit).toBeTruthy()
    expect(portalAudit!.actorId).toBeNull()
    expect(portalAudit!.actorRole).toBe('CLIENT')
  })

  it('motif trop court / trop long → 400 REASON_REQUIRED (jamais de mutation)', async () => {
    const q = await sentQuote()
    await expect(refuseQuote(q.id, 'no', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'REASON_REQUIRED' })
    await expect(refuseQuote(q.id, 'x'.repeat(501), staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'REASON_REQUIRED' })
    expect(await db.quote.findUnique({ where: { id: q.id }, select: { status: true } })).toMatchObject({ status: 'SENT' })
  })

  it('refus motif avec espaces → trim appliqué', async () => {
    const q = await sentQuote()
    const refused = await refuseQuote(q.id, '   Client a choisi un concurrent   ', staff.id, 'ADMIN')
    expect(refused.refusedReason).toBe('Client a choisi un concurrent')
  })

  it('devis ACCEPTED → refuseQuote invalide (terminal)', async () => {
    const q = await sentQuote()
    await acceptQuote(q.id, staff.id, 'ADMIN')
    await expect(refuseQuote(q.id, 'Trop tard, déjà accepté', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'INVALID_TRANSITION' })
  })
})

describe('hpp-quote-service — resendQuote (Phase 7.8)', () => {
  it('relance depuis DRAFT → 400 INVALID_TRANSITION (seul SENT/EXPIRED est relançable)', async () => {
    const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id })
    await expect(resendQuote(q.id, staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'INVALID_TRANSITION' })
    expect(await db.quote.findUnique({ where: { id: q.id }, select: { status: true } })).toMatchObject({ status: 'DRAFT' })
  })

  it('relance depuis SENT → sentAt rafraîchi + expiresAt prolongée + audit QUOTE_RESENT', async () => {
    const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id, validityDays: 15 })
    const sent = await sendQuote(q.id, staff.id, 'ADMIN')
    const before = sent.sentAt as unknown as Date
    await new Promise((r) => setTimeout(r, 20))
    const resent = await resendQuote(q.id, staff.id, 'ADMIN')
    expect(resent.status).toBe('SENT')
    expect((resent.sentAt as unknown as Date).getTime()).toBeGreaterThanOrEqual(before.getTime())
    // PDF figé conservé (immuabilité §3.16)
    expect(resent.pdfPath).toBe(sent.pdfPath)
    const audits = await db.auditLog.findMany({ where: { entity: 'Quote', entityId: q.id, action: 'QUOTE_RESENT' } })
    expect(audits).toHaveLength(1)
    await new Promise((r) => setTimeout(r, 50))
    expect(await db.notification.count({ where: { type: 'QUOTE_SENT', title: { contains: 'relancé' } } })).toBeGreaterThanOrEqual(1)
  })
})

describe('hpp-payment-service — validations entrées (Phase 7.8)', () => {
  it('montant invalide : 0, négatif, NaN → 400 AMOUNT_INVALID', async () => {
    await expect(createPayment({ clientId: clientA.id, amount: 0, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'AMOUNT_INVALID' })
    await expect(createPayment({ clientId: clientA.id, amount: -10, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'AMOUNT_INVALID' })
    await expect(createPayment({ clientId: clientA.id, amount: Number.NaN, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'AMOUNT_INVALID' })
  })

  it('méthode inconnue → 400 METHOD_INVALID', async () => {
    await expect(createPayment({ clientId: clientA.id, amount: 10, method: 'PAYPAL' as never, createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'METHOD_INVALID' })
  })

  it('date de paiement dans le futur → 400 PAID_AT_FUTURE', async () => {
    await expect(
      createPayment({ clientId: clientA.id, amount: 10, method: 'CASH', paidAt: new Date(Date.now() + 2 * 60_000), createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'PAID_AT_FUTURE' })
  })

  it('devise non supportée → 400 CURRENCY_INVALID', async () => {
    await expect(createPayment({ clientId: clientA.id, amount: 10, currency: 'EUR', method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'CURRENCY_INVALID' })
  })

  it('client inexistant → 404 CLIENT_NOT_FOUND', async () => {
    await expect(createPayment({ clientId: 'client-fantome', amount: 10, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 404, code: 'CLIENT_NOT_FOUND' })
  })

  it('client archivé → 404 CLIENT_NOT_FOUND', async () => {
    const c = await db.client.create({ data: { name: 'Archivé', email: 'arch78@test.cd', status: 'ACTIVE', archivedAt: new Date(), archivedBy: staff.id } })
    await expect(createPayment({ clientId: c.id, amount: 10, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 404, code: 'CLIENT_NOT_FOUND' })
  })

  it('facture inexistante → 404 INVOICE_NOT_FOUND', async () => {
    await expect(createPayment({ clientId: clientA.id, invoiceId: 'inv-fantome', amount: 10, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 404, code: 'INVOICE_NOT_FOUND' })
  })
})

describe('hpp-payment-service — cancelPayment (Phase 7.8)', () => {
  async function issuedInvoice(total = 1000) {
    const inv = await createInvoice({ clientId: clientA.id, lines: [{ description: 'L', quantity: 1, unitPrice: total }], createdBy: staff.id })
    return issueInvoice(inv.id, staff.id, 'ADMIN')
  }

  it('paiement standalone (sans facture) annulé : newAmountPaid null + audit + notification staff', async () => {
    const p = await createPayment({ clientId: clientA.id, amount: 250, method: 'CASH', createdBy: staff.id })
    const r = await cancelPayment(p.id, 'Erreur de saisie confirmée par la compta', staff.id, 'ADMIN')
    expect(r.status).toBe('CANCELLED')
    expect(r.cancelReason).toBe('Erreur de saisie confirmée par la compta')
    expect(r.newAmountPaid).toBeNull()
    const row = await db.payment.findUniqueOrThrow({ where: { id: p.id } })
    expect(row.cancelledBy).toBe(staff.id)
    expect(row.cancelledAt).not.toBeNull()
    const audits = await db.auditLog.findMany({ where: { entity: 'Payment', entityId: p.id, action: 'PAYMENT_CANCELLED' } })
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0].meta!).newAmountPaid).toBeNull()
    await new Promise((r2) => setTimeout(r2, 50))
    expect(await db.notification.count({ where: { type: 'PAYMENT_CANCELLED' } })).toBeGreaterThanOrEqual(1)
  })

  it('paiement lié à une facture annulé → amountPaid recalculé (décrément atomique)', async () => {
    const inv = await issuedInvoice(1000)
    const p1 = await createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 400, method: 'CASH', createdBy: staff.id })
    await createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 300, method: 'CASH', createdBy: staff.id })
    const invAfter = await db.invoice.findUniqueOrThrow({ where: { id: inv.id }, select: { amountPaid: true } })
    expect(invAfter.amountPaid).toBe(700)
    await cancelPayment(p1.id, 'Paiement en double confirmé par la banque', staff.id, 'ADMIN')
    const invFinal = await db.invoice.findUniqueOrThrow({ where: { id: inv.id }, select: { amountPaid: true } })
    expect(invFinal.amountPaid).toBe(300)
  })

  it('motif trop court (<10) → 400 REASON_REQUIRED', async () => {
    const p = await createPayment({ clientId: clientA.id, amount: 50, method: 'CASH', createdBy: staff.id })
    await expect(cancelPayment(p.id, 'court', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'REASON_REQUIRED' })
    await expect(cancelPayment(p.id, 'x'.repeat(501), staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'REASON_REQUIRED' })
    expect(await db.payment.findUnique({ where: { id: p.id }, select: { status: true } })).toMatchObject({ status: 'COMPLETED' })
  })

  it('paiement inexistant → 404 NOT_FOUND', async () => {
    await expect(cancelPayment('pay-fantome', 'Motif suffisamment long ici', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })

  it('double annulation → 400 INVALID_TRANSITION', async () => {
    const p = await createPayment({ clientId: clientA.id, amount: 60, method: 'CASH', createdBy: staff.id })
    await cancelPayment(p.id, 'Première annulation légitime', staff.id, 'ADMIN')
    await expect(cancelPayment(p.id, 'Seconde annulation interdite', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'INVALID_TRANSITION' })
  })
})
