/**
 * TESTS LÉGAUX CRITIQUES PHASE 3 (§9.1) — factures, numérotation, immuabilité, paiements.
 * DB dédiée db/test-custom.db + stockage PDF isolé /tmp/hpp-test-storage.
 * Ces tests prouvent la conformité légale : zéro trou de numérotation, immuabilité ISSUED,
 * rollback émission, VOID conserve le numéro, paiements atomiques et cohérents.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { rmSync, existsSync, readFileSync, statSync } from 'fs'
import { createHash } from 'crypto'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  createInvoice, issueInvoice, voidInvoice, updateInvoice, notifyOverdueInvoices,
  __setInvoicePdfRenderers,
} from '@/lib/hpp-invoice-service'
import { createPayment, cancelPayment, PAYMENT_METHODS } from '@/lib/hpp-payment-service'
import { createQuote, sendQuote, acceptQuote, refuseQuote, cancelQuote, resendQuote, duplicateQuote, convertQuoteToOrder, deleteQuote, updateQuote, expireDueQuotes, __setQuotePdfRenderer } from '@/lib/hpp-quote-service'
import { createOrder, confirmOrder, startOrder, deliverOrder, cancelOrder, deleteOrder } from '@/lib/hpp-order-service'
import { computeTotals, validateCurrency, round2 } from '@/lib/hpp-currency'
import { HttpError } from '@/lib/hpp-errors'

const STORAGE = '/tmp/hpp-test-storage'
const FAKE_PDF = async (): Promise<Uint8Array> => new TextEncoder().encode('%PDF-FAKE')
const FAILING_PDF = async (): Promise<Uint8Array> => {
  throw new Error('PDF engine down')
}

beforeEach(async () => {
  await cleanupDb()
  rmSync(STORAGE, { recursive: true, force: true })
  process.env.HPP_UPLOAD_DIR = `${STORAGE}/uploads`
  process.env.HPP_INVOICE_DIR = `${STORAGE}/invoices`
  __setInvoicePdfRenderers(FAKE_PDF, FAKE_PDF)
  __setQuotePdfRenderer(FAKE_PDF)
})

afterAll(() => {
  rmSync(STORAGE, { recursive: true, force: true })
})

let seedSeq = 0
async function seed() {
  seedSeq++
  const sfx = `${seedSeq}-${Date.now().toString(36)}`
  const staff = await db.user.create({ data: { email: `staff-${sfx}@test.hpp`, passwordHash: 'x', name: 'Staff', role: 'ADMIN' } })
  const commercial = await db.user.create({ data: { email: `comm-${sfx}@test.hpp`, passwordHash: 'x', name: 'Comm', role: 'COMMERCIAL' } })
  const clientA = await db.client.create({ data: { name: 'Client A', email: `a-${sfx}@test.cd`, status: 'ACTIVE' } })
  const clientB = await db.client.create({ data: { name: 'Client B', email: `b-${sfx}@test.cd`, status: 'ACTIVE' } })
  return { staff, commercial, clientA, clientB }
}

function lines(n = 1, unitPrice = 100) {
  return Array.from({ length: n }, (_, i) => ({ description: `Ligne ${i + 1}`, quantity: 1, unitPrice }))
}

// ============================================================
// 1. NUMÉROTATION FACTURE — ZÉRO TROU (§7.1, interdits 28)
// ============================================================

describe('Numérotation facture — CRITIQUE LÉGAL', () => {
  it('100 émissions consécutives → FAC-YYYY-0001 à 0100, aucun trou', async () => {
    const { staff, clientA } = await seed()
    const year = new Date().getFullYear()
    for (let i = 1; i <= 100; i++) {
      const inv = await createInvoice({ clientId: clientA.id, lines: lines(2), createdBy: staff.id })
      const issued = await issueInvoice(inv.id, staff.id, 'ADMIN')
      expect(issued.number).toBe(`FAC-${year}-${String(i).padStart(4, '0')}`)
    }
    const counter = await db.sequenceCounter.findUnique({ where: { type_year: { type: 'FAC', year } } })
    expect(counter?.current).toBe(100)
  })

  it('10 émissions simultanées → 10 numéros distincts, sans trou ni doublon', async () => {
    const { staff, clientA } = await seed()
    const year = new Date().getFullYear()
    const drafts = await Promise.all(Array.from({ length: 10 }, () => createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })))
    const issued = await Promise.all(drafts.map((d) => issueInvoice(d.id, staff.id, 'ADMIN')))
    const numbers = issued.map((i) => i.number!).sort()
    expect(new Set(numbers).size).toBe(10)
    const expected = Array.from({ length: 10 }, (_, i) => `FAC-${year}-${String(i + 1).padStart(4, '0')}`)
    expect(numbers).toEqual(expected)
  })

  it('Rollback émission : PDF défaillant → aucun numéro consommé, reste DRAFT', async () => {
    const { staff, clientA } = await seed()
    __setInvoicePdfRenderers(FAILING_PDF)
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await expect(issueInvoice(inv.id, staff.id, 'ADMIN')).rejects.toMatchObject({ code: 'PDF_GENERATION_FAILED' })
    const fresh = await db.invoice.findUnique({ where: { id: inv.id } })
    expect(fresh?.status).toBe('DRAFT')
    expect(fresh?.number).toBeNull()
    const counter = await db.sequenceCounter.findUnique({ where: { type_year: { type: 'FAC', year: new Date().getFullYear() } } })
    expect(counter?.current ?? 0).toBe(0)
    // Réparation : PDF rétabli → l'émission consomme le numéro 0001 (pas 0002)
    __setInvoicePdfRenderers(FAKE_PDF)
    const issued = await issueInvoice(inv.id, staff.id, 'ADMIN')
    expect(issued.number).toBe(`FAC-${new Date().getFullYear()}-0001`)
  })

  it('VOID conserve le numéro consommé : prochaine émission = numéro suivant (jamais réutilisé)', async () => {
    const { staff, clientA } = await seed()
    const year = new Date().getFullYear()
    const inv1 = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const issued1 = await issueInvoice(inv1.id, staff.id, 'ADMIN')
    const voided = await voidInvoice(inv1.id, 'Erreur de saisie du montant principal', staff.id, 'ADMIN')
    expect(voided.status).toBe('VOID')
    expect(voided.number).toBe(issued1.number) // numéro conservé
    const inv2 = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const issued2 = await issueInvoice(inv2.id, staff.id, 'ADMIN')
    expect(issued2.number).toBe(`FAC-${year}-0002`) // pas de réutilisation
  })

  it('DRAFT n a pas de numéro légal — draftRef interne seulement (D-P3-1)', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    expect(inv.number).toBeNull()
    expect(inv.draftRef).toMatch(/^DRAFT-/)
  })

  it('VOID sans raison / raison < 10 chars → 400', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await issueInvoice(inv.id, staff.id, 'ADMIN')
    await expect(voidInvoice(inv.id, 'court', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'REASON_REQUIRED' })
  })

  it('VOID avec paiements liés → 409 PAYMENTS_ATTACHED (D-P3-2)', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(1, 500), createdBy: staff.id })
    await issueInvoice(inv.id, staff.id, 'ADMIN')
    await createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 200, method: 'M_PESA', externalRef: 'MP-123', createdBy: staff.id })
    await expect(voidInvoice(inv.id, 'Annulation avec paiements attachés', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 409, code: 'PAYMENTS_ATTACHED' })
  })
})

// ============================================================
// 2. IMMUTABILITÉ ISSUED (§7.2, interdits 25/26/27/37)
// ============================================================

describe('Immuabilité facture ISSUED — CRITIQUE LÉGAL', () => {
  async function issuedInvoice() {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const issued = await issueInvoice(inv.id, staff.id, 'ADMIN')
    return { staff, clientA, inv: issued }
  }

  it('PATCH sur ISSUED → 403 INVOICE_IMMUTABLE', async () => {
    const { staff, inv } = await issuedInvoice()
    await expect(updateInvoice(inv.id, staff.id, 'ADMIN', { notesPublic: 'tentative' })).rejects.toMatchObject({ status: 403, code: 'INVOICE_IMMUTABLE' })
  })

  it('DELETE sur ISSUED → 403 (aucune route de suppression — vérif service : le statut ne permet pas la mutation)', async () => {
    const { staff, inv } = await issuedInvoice()
    // assertInvoiceMutable est le garde-fou serveur de toute route de mutation/suppression
    const { assertInvoiceMutable } = await import('@/lib/hpp-commerce-transitions')
    expect(() => assertInvoiceMutable(inv)).toThrow()
    const fresh = await db.invoice.findUnique({ where: { id: inv.id } })
    expect(fresh?.status).toBe('ISSUED')
  })

  it('pdfPath + pdfHash figés, hash = sha256 du fichier réel ; changement → détection', async () => {
    const { staff, inv } = await issuedInvoice()
    expect(inv.pdfPath).toBeTruthy()
    expect(inv.pdfHash).toBeTruthy()
    const file = readFileSync(`${STORAGE}/${inv.pdfPath}`) // pdfPath inclut le préfixe invoices/
    expect(createHash('sha256').update(file).digest('hex')).toBe(inv.pdfHash)
    // chmod 0444 (lecture seule OS)
    expect((statSync(`${STORAGE}/${inv.pdfPath}`).mode & 0o222) === 0).toBe(true)
    // PATCH → 403 → pdfHash inchangé
    await expect(updateInvoice(inv.id, staff.id, 'ADMIN', { lines: lines(3, 999) })).rejects.toMatchObject({ status: 403 })
    const fresh = await db.invoice.findUnique({ where: { id: inv.id } })
    expect(fresh?.pdfHash).toBe(inv.pdfHash)
    expect(fresh?.pdfPath).toBe(inv.pdfPath)
  })

  it('PDF VOID séparé : pdfPath original inchangé + voidPdfPath généré (D-P3-4)', async () => {
    const { staff, inv } = await issuedInvoice()
    const voided = await voidInvoice(inv.id, 'Doublon commercial avéré et confirmé', staff.id, 'ADMIN')
    expect(voided.pdfPath).toBe(inv.pdfPath)
    expect(voided.voidPdfPath).toBeTruthy()
    expect(voided.voidPdfPath).not.toBe(inv.pdfPath)
    expect(existsSync(`${STORAGE}/${voided.voidPdfPath}`)).toBe(true)
    expect(existsSync(`${STORAGE}/${inv.pdfPath}`)).toBe(true)
  })
})

// ============================================================
// 3. PAIEMENTS (§7.4, interdits 30-35)
// ============================================================

describe('Paiements — CRITIQUE FINANCIER', () => {
  async function issuedInvoiceWithTotal(total: number) {
    const { staff, commercial, clientA, clientB } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(1, total), createdBy: staff.id })
    const issued = await issueInvoice(inv.id, staff.id, 'ADMIN')
    return { staff, commercial, clientA, clientB, inv: issued }
  }

  it('3 paiements partiels → amountPaid = total → badge Payée (recalcul somme COMPLETED)', async () => {
    const { staff, clientA, inv } = await issuedInvoiceWithTotal(1000)
    await createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 300, method: 'ORANGE', externalRef: 'OM-1', createdBy: staff.id })
    await createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 300, method: 'M_PESA', externalRef: 'MP-2', createdBy: staff.id })
    const p3 = await createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 400, method: 'CASH', createdBy: staff.id })
    expect(p3.reference).toBe(`PAY-${new Date().getFullYear()}-0003`)
    const fresh = await db.invoice.findUnique({ where: { id: inv.id } })
    expect(fresh?.amountPaid).toBe(1000)
    expect(fresh!.amountPaid >= fresh!.total).toBe(true) // condition badge Payée
  })

  it('4e paiement quand solde réglé → 403 BALANCE_SETTLED', async () => {
    const { staff, clientA, inv } = await issuedInvoiceWithTotal(1000)
    await createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 1000, method: 'CASH', createdBy: staff.id })
    await expect(createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 100, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 403, code: 'BALANCE_SETTLED' })
  })

  it('paiement > solde restant → 403 AMOUNT_EXCEEDS_BALANCE (interdit 31)', async () => {
    const { staff, clientA, inv } = await issuedInvoiceWithTotal(1000)
    await expect(createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 1500, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 403, code: 'AMOUNT_EXCEEDS_BALANCE' })
  })

  it('paiement sur facture VOID → 403 (interdit 30)', async () => {
    const { staff, clientA, inv } = await issuedInvoiceWithTotal(1000)
    await voidInvoice(inv.id, 'Facture annulée par erreur de service', staff.id, 'ADMIN')
    await expect(createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 500, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 403, code: 'INVOICE_VOIDED' })
  })

  it('paiement en devise différente → 403 CURRENCY_MISMATCH (D-P3-3, interdit 32)', async () => {
    const { staff, clientA, inv } = await issuedInvoiceWithTotal(1000)
    await expect(createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 500, currency: 'CDF', method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 403, code: 'CURRENCY_MISMATCH' })
  })

  it('paiement sur facture DRAFT → 400 (facture non émise)', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await expect(createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 50, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'INVOICE_NOT_ISSUED' })
  })

  it('facture CDF sans exchangeRate → 400 CURRENCY_INVALID (§7.5)', async () => {
    const { staff, clientA } = await seed()
    await expect(createInvoice({ clientId: clientA.id, lines: lines(), currency: 'CDF', createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'CURRENCY_INVALID' })
  })

  it('paiement CDF sur facture CDF (avec rate) fonctionne + équivalent tracé', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(1, 2500000), currency: 'CDF', exchangeRate: 2500, createdBy: staff.id })
    const issued = await issueInvoice(inv.id, staff.id, 'ADMIN')
    const p = await createPayment({ clientId: clientA.id, invoiceId: issued.id, amount: 1250000, currency: 'CDF', method: 'M_PESA', externalRef: 'MP-99', createdBy: staff.id })
    expect(p.amount).toBe(1250000)
    const fresh = await db.invoice.findUnique({ where: { id: issued.id } })
    expect(fresh?.amountPaid).toBe(1250000)
  })

  it('annulation paiement : décrémente amountPaid + audit PAYMENT_CANCELLED', async () => {
    const { staff, clientA, inv } = await issuedInvoiceWithTotal(1000)
    const p = await createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 600, method: 'VIREMENT', externalRef: 'VIR-7', createdBy: staff.id })
    const cancelled = await cancelPayment(p.id, 'Paiement en double confirmé par la banque', staff.id, 'ADMIN')
    expect(cancelled.status).toBe('CANCELLED')
    const fresh = await db.invoice.findUnique({ where: { id: inv.id } })
    expect(fresh?.amountPaid).toBe(0)
    const audit = await db.auditLog.findFirst({ where: { action: 'PAYMENT_CANCELLED', entityId: p.id } })
    expect(audit).toBeTruthy()
    expect(JSON.parse(audit!.meta!)).toMatchObject({ reference: p.reference, newAmountPaid: 0 })
  })

  it('paiement hors facture (dépôt) autorisé + audit sans invoiceId (§7.4 règle 7)', async () => {
    const { staff, clientA } = await seed()
    const p = await createPayment({ clientId: clientA.id, amount: 250, method: 'CASH', createdBy: staff.id })
    expect(p.invoiceId).toBeNull()
    const audit = await db.auditLog.findFirst({ where: { action: 'PAYMENT_RECORDED', entityId: p.id } })
    expect(JSON.parse(audit!.meta!).invoiceId).toBeNull()
  })

  it('externalRef obligatoire sauf CASH (§3.11)', async () => {
    const { staff, clientA } = await seed()
    await expect(createPayment({ clientId: clientA.id, amount: 50, method: 'M_PESA', createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'EXTERNAL_REF_REQUIRED' })
    const ok = await createPayment({ clientId: clientA.id, amount: 50, method: 'CASH', createdBy: staff.id })
    expect(ok.reference).toBeTruthy()
  })

  it('numéros PAY séquentiels sans doublon en concurrence', async () => {
    const { staff, clientA, inv } = await issuedInvoiceWithTotal(3000)
    const created = await Promise.all(
      Array.from({ length: 6 }, () => createPayment({ clientId: clientA.id, invoiceId: inv.id, amount: 100, method: 'CASH', createdBy: staff.id }).catch(() => null)),
    )
    // Certaines réponses peuvent être des rejets de solde selon l'ordre — le total payé ne dépasse jamais total
    const fresh = await db.invoice.findUnique({ where: { id: inv.id } })
    expect(fresh!.amountPaid).toBeLessThanOrEqual(3000)
    const refs = (await db.payment.findMany({ where: { clientId: clientA.id }, select: { reference: true } })).map((p) => p.reference)
    expect(new Set(refs).size).toBe(refs.length)
    void created
  })

  it('méthodes supportées : M_PESA ORANGE AIRTEL VIREMENT CASH AUTRE', () => {
    expect(PAYMENT_METHODS).toEqual(['M_PESA', 'ORANGE', 'AIRTEL', 'VIREMENT', 'CASH', 'AUTRE'])
  })

  it('CLIENT_B ne peut pas payer la facture de CLIENT_A (isolation)', async () => {
    const { staff, clientA, clientB, inv } = await issuedInvoiceWithTotal(1000)
    await expect(createPayment({ clientId: clientB.id, invoiceId: inv.id, amount: 500, method: 'CASH', createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'CLIENT_MISMATCH' })
    void clientA
  })
})

// ============================================================
// 4. DEVIS (transitions, immuabilité SENT, expiration, duplication)
// ============================================================

describe('Devis — transitions et immuabilité', () => {
  async function sentQuote() {
    const { staff, commercial, clientA } = await seed()
    const q = await createQuote({ clientId: clientA.id, lines: lines(2), createdBy: commercial.id })
    const sent = await sendQuote(q.id, commercial.id, 'COMMERCIAL')
    return { staff, commercial, clientA, q: sent }
  }

  it('création : numéro DEV à la création, statut DRAFT, expiresAt = création + validityDays', async () => {
    const { commercial, clientA } = await seed()
    const q = await createQuote({ clientId: clientA.id, lines: lines(2, 100), validityDays: 15, createdBy: commercial.id })
    expect(q.number).toMatch(/^DEV-\d{4}-0001$/)
    expect(q.status).toBe('DRAFT')
    const diff = q.expiresAt!.getTime() - q.createdAt.getTime()
    expect(Math.round(diff / 86400000)).toBe(15)
  })

  it('totaux : remise % + TVA calculés (remise 10% sur 200 + TVA 16% = 194.4)', async () => {
    const { commercial, clientA } = await seed()
    const q = await createQuote({ clientId: clientA.id, lines: lines(2, 100), discount: 10, discountType: 'PERCENT', taxRate: 16, createdBy: commercial.id })
    expect(q.subtotal).toBe(200)
    expect(q.taxAmount).toBe(round2(180 * 0.16))
    expect(q.total).toBe(round2(180 * 1.16))
  })

  it('modification après SENT → 403 QUOTE_IMMUTABLE (interdit 36)', async () => {
    const { commercial, q } = await sentQuote()
    await expect(updateQuote(q.id, commercial.id, { lines: lines(3) })).rejects.toMatchObject({ status: 403, code: 'QUOTE_IMMUTABLE' })
  })

  it('transitions invalides → 400 INVALID_TRANSITION', async () => {
    const { commercial, clientA } = await seed()
    const q = await createQuote({ clientId: clientA.id, lines: lines(), createdBy: commercial.id })
    // DRAFT → ACCEPTED interdit (doit passer par SENT)
    await expect(acceptQuote(q.id, commercial.id, 'COMMERCIAL')).rejects.toMatchObject({ status: 400, code: 'INVALID_TRANSITION' })
    // DRAFT → REFUSED interdit
    await expect(refuseQuote(q.id, 'Refus direct sans envoi', commercial.id, 'COMMERCIAL')).rejects.toMatchObject({ status: 400 })
  })

  it('send → PDF figé + hash ; accept (client) → ACCEPTED + acceptedBy=CLIENT', async () => {
    const { q } = await sentQuote()
    expect(q.pdfPath).toBeTruthy()
    expect(q.pdfHash).toBeTruthy()
    const accepted = await acceptQuote(q.id, 'client-user', 'CLIENT', { byClient: true })
    expect(accepted.status).toBe('ACCEPTED')
    expect(accepted.acceptedBy).toBe('CLIENT')
    const audit = await db.auditLog.findFirst({ where: { action: 'PORTAL_QUOTE_ACCEPTED', entityId: q.id } })
    expect(audit).toBeTruthy()
  })

  it('acceptation client d un devis expiré → 403 QUOTE_EXPIRED (staff override OK)', async () => {
    const { commercial, clientA } = await seed()
    const q = await createQuote({ clientId: clientA.id, lines: lines(), createdBy: commercial.id })
    const sent = await sendQuote(q.id, commercial.id, 'COMMERCIAL')
    // Simule expiration
    await db.quote.update({ where: { id: q.id }, data: { expiresAt: new Date(Date.now() - 86400000) } })
    await expect(acceptQuote(q.id, 'client', 'CLIENT', { byClient: true })).rejects.toMatchObject({ status: 403, code: 'QUOTE_EXPIRED' })
    const staffAccepted = await acceptQuote(q.id, commercial.id, 'COMMERCIAL')
    expect(staffAccepted.status).toBe('ACCEPTED')
    void sent
  })

  it('cancel depuis SENT → CANCELLED avec raison obligatoire', async () => {
    const { commercial, q } = await sentQuote()
    await expect(cancelQuote(q.id, '', commercial.id, 'COMMERCIAL')).rejects.toMatchObject({ status: 400 })
    const c = await cancelQuote(q.id, 'Client a retiré sa demande', commercial.id, 'COMMERCIAL')
    expect(c.status).toBe('CANCELLED')
  })

  it('resend depuis EXPIRED → SENT + validité prolongée + PDF original conservé', async () => {
    const { commercial, clientA } = await seed()
    const q = await createQuote({ clientId: clientA.id, lines: lines(), createdBy: commercial.id })
    const sent = await sendQuote(q.id, commercial.id, 'COMMERCIAL')
    await db.quote.update({ where: { id: q.id }, data: { status: 'EXPIRED' } })
    const resent = await resendQuote(q.id, commercial.id, 'COMMERCIAL')
    expect(resent.status).toBe('SENT')
    expect(resent.expiresAt!.getTime()).toBeGreaterThan(Date.now())
    expect(resent.pdfPath).toBe(sent.pdfPath) // PDF figé conservé (§3.16)
  })

  it('duplicate → nouveau DRAFT, nouveau numéro DEV, mêmes lignes', async () => {
    const { commercial, q } = await sentQuote()
    const dup = await duplicateQuote(q.id, commercial.id)
    expect(dup.status).toBe('DRAFT')
    expect(dup.number).not.toBe(q.number)
    expect(dup.number).toMatch(/-0002$/)
    expect(dup.lines.length).toBe(q.lines.length)
  })

  it('delete DRAFT OK ; delete SENT → 403', async () => {
    const { commercial, clientA } = await seed()
    const q1 = await createQuote({ clientId: clientA.id, lines: lines(), createdBy: commercial.id })
    await deleteQuote(q1.id, commercial.id, 'COMMERCIAL')
    expect(await db.quote.findUnique({ where: { id: q1.id } })).toBeNull()
    const { q } = await sentQuote()
    await expect(deleteQuote(q.id, commercial.id, 'COMMERCIAL')).rejects.toMatchObject({ status: 403 })
  })

  it('conversion to-order depuis SENT → 403 (interdit 42) ; depuis ACCEPTED → commande créée PENDING + quoteId tracé', async () => {
    const { commercial, q } = await sentQuote()
    await expect(convertQuoteToOrder(q.id, commercial.id, 'COMMERCIAL')).rejects.toMatchObject({ status: 403, code: 'QUOTE_NOT_ACCEPTED' })
    await acceptQuote(q.id, commercial.id, 'COMMERCIAL')
    const order = await convertQuoteToOrder(q.id, commercial.id, 'COMMERCIAL')
    expect(order.status).toBe('PENDING')
    expect(order.number).toMatch(/^CMD-\d{4}-0001$/)
    expect(order.quoteId).toBe(q.id)
    const audit = await db.auditLog.findFirst({ where: { action: 'QUOTE_CONVERTED_TO_ORDER', entityId: q.id } })
    expect(audit).toBeTruthy()
  })

  it('expiration cron : SENT expiré → EXPIRED + notification staff ; expiring soon → QUOTE_EXPIRING', async () => {
    const { commercial, clientA, staff } = await seed()
    void staff
    const q = await createQuote({ clientId: clientA.id, lines: lines(), createdBy: commercial.id })
    await sendQuote(q.id, commercial.id, 'COMMERCIAL')
    // Déjà expiré
    await db.quote.update({ where: { id: q.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    const q2 = await createQuote({ clientId: clientA.id, lines: lines(), createdBy: commercial.id })
    const sent2 = await sendQuote(q2.id, commercial.id, 'COMMERCIAL')
    // Expire dans 2 jours
    await db.quote.update({ where: { id: q2.id }, data: { expiresAt: new Date(Date.now() + 2 * 86400000) } })
    const { expired, expiringSoon } = await expireDueQuotes()
    expect(expired.length).toBe(1)
    expect(expiringSoon).toContain(sent2.number)
    const fresh = await db.quote.findUnique({ where: { id: q.id } })
    expect(fresh?.status).toBe('EXPIRED')
    const notif = await db.notification.findFirst({ where: { type: 'QUOTE_EXPIRED', channel: 'IN_APP' } })
    expect(notif).toBeTruthy()
  })
})

// ============================================================
// 5. COMMANDES (transitions, facturation, annulation)
// ============================================================

describe('Commandes — machine à états', () => {
  it('cycle complet PENDING → CONFIRMED → IN_PROGRESS → DELIVERED avec dates', async () => {
    const { staff, clientA } = await seed()
    const o = await createOrder({ clientId: clientA.id, lines: lines(2, 50), createdBy: staff.id })
    expect(o.status).toBe('PENDING')
    const c = await confirmOrder(o.id, staff.id, 'ADMIN')
    expect(c.status).toBe('CONFIRMED')
    expect(c.confirmedAt).toBeTruthy()
    const s = await startOrder(o.id, staff.id, 'ADMIN')
    expect(s.status).toBe('IN_PROGRESS')
    const d = await deliverOrder(o.id, staff.id, 'ADMIN')
    expect(d.status).toBe('DELIVERED')
    // DELIVERED terminal
    await expect(cancelOrder(o.id, 'Annulation après livraison', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'INVALID_TRANSITION' })
  })

  it('cancel depuis PENDING avec raison → CANCELLED', async () => {
    const { staff, clientA } = await seed()
    const o = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const c = await cancelOrder(o.id, 'Client a annulé la commande', staff.id, 'ADMIN')
    expect(c.status).toBe('CANCELLED')
    expect(c.cancelReason).toBe('Client a annulé la commande')
  })

  it('facturation commande CANCELLED → 403 (interdit 44)', async () => {
    const { staff, clientA } = await seed()
    const o = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await cancelOrder(o.id, 'Commande annulée avant démarrage', staff.id, 'ADMIN')
    const { createInvoice } = await import('@/lib/hpp-invoice-service')
    await expect(createInvoice({ clientId: clientA.id, orderId: o.id, lines: lines(), createdBy: staff.id })).rejects.toMatchObject({ status: 403, code: 'ORDER_CANCELLED' })
  })

  it('delete PENDING OK ; delete CONFIRMED → 403', async () => {
    const { staff, clientA } = await seed()
    const o1 = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await deleteOrder(o1.id, staff.id, 'ADMIN')
    const o2 = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await confirmOrder(o2.id, staff.id, 'ADMIN')
    await expect(deleteOrder(o2.id, staff.id, 'ADMIN')).rejects.toMatchObject({ status: 403 })
  })

  it('liaison devis non-ACCEPTED à une commande → 403', async () => {
    const { commercial, clientA } = await seed()
    const q = await createQuote({ clientId: clientA.id, lines: lines(), createdBy: commercial.id })
    await expect(createOrder({ clientId: clientA.id, quoteId: q.id, lines: lines(), createdBy: commercial.id })).rejects.toMatchObject({ status: 403, code: 'QUOTE_NOT_ACCEPTED' })
  })
})

// ============================================================
// 6. OVERDUE + DEVISE + OUTILS
// ============================================================

describe('Overdue + devise', () => {
  it('notifyOverdueInvoices : facture ISSUED échue non payée → INVOICE_OVERDUE ; payée → rien', async () => {
    const { staff, clientA } = await seed()
    void staff
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(1, 800), createdBy: staff.id })
    const issued = await issueInvoice(inv.id, staff.id, 'ADMIN')
    const past = new Date(Date.now() - 40 * 86400000)
    await db.invoice.update({ where: { id: issued.id }, data: { dueAt: past } })
    await notifyOverdueInvoices()
    const staffNotifs = await db.notification.findMany({ where: { type: 'INVOICE_OVERDUE' } })
    expect(staffNotifs.length).toBeGreaterThan(0)
    // Payée intégralement → plus d'overdue
    await createPayment({ clientId: clientA.id, invoiceId: issued.id, amount: 800, method: 'CASH', createdBy: staff.id })
    // Nettoie les notifs pour re-test
    await db.notification.deleteMany({ where: { type: 'INVOICE_OVERDUE' } })
    await notifyOverdueInvoices()
    expect(await db.notification.count({ where: { type: 'INVOICE_OVERDUE' } })).toBe(0)
  })

  it('validateCurrency : CDF sans taux → throw ; USD sans taux → OK', () => {
    expect(() => validateCurrency('CDF')).toThrow()
    expect(() => validateCurrency('CDF', 2500)).not.toThrow()
    expect(() => validateCurrency('USD')).not.toThrow()
    expect(() => validateCurrency('EUR')).toThrow()
  })

  it('computeTotals : remise FIXED plafonnée au sous-total, TVA sur base nette', () => {
    const t = computeTotals([{ quantity: 2, unitPrice: 50 }], 500, 'FIXED', 10)
    expect(t.discountAmount).toBe(100) // plafonné
    expect(t.taxAmount).toBe(0)
    expect(t.total).toBe(0)
    const t2 = computeTotals([{ quantity: 1, unitPrice: 333.33 }], 0, null, 0)
    expect(t2.total).toBe(333.33)
  })

  it('HttpError status/codes cohérents sur les refus financiers', () => {
    const e = new HttpError(403, 'INVOICE_IMMUTABLE')
    expect(e.status).toBe(403)
    expect(e.code).toBe('INVOICE_IMMUTABLE')
  })
})
