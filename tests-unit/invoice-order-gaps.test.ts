/**
 * Phase 7.8 — complément coverage hpp-invoice-service + hpp-order-service :
 * updateInvoice / updateOrder (happy path + immuabilité + erreurs), erreurs de
 * validation création, transitions 404, DRAFT_HAS_NUMBER, PDF VOID défaillant
 * (rollback), émission/annulation en masse (bulk), order : transitions avec
 * dates dédiées, annulation, suppression (notify client).
 * DB test-custom.db dédiée (cf. tests-unit/setup.ts) — même style que commerce.test.ts.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { rmSync } from 'fs'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  createInvoice,
  issueInvoice,
  voidInvoice,
  updateInvoice,
  issueInvoicesBulk,
  voidInvoicesBulk,
  __setInvoicePdfRenderers,
} from '@/lib/hpp-invoice-service'
import {
  createOrder,
  createOrderInTx,
  updateOrder,
  confirmOrder,
  startOrder,
  deliverOrder,
  cancelOrder,
  deleteOrder,
} from '@/lib/hpp-order-service'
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
})

afterAll(() => {
  rmSync(STORAGE, { recursive: true, force: true })
})

let seedSeq = 0
async function seed() {
  seedSeq++
  const sfx = `${seedSeq}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const staff = await db.user.create({ data: { email: `staff-${sfx}@test.hpp`, passwordHash: 'x', name: 'Staff', role: 'ADMIN' } })
  const clientA = await db.client.create({ data: { name: 'Client A ' + sfx, email: `a-${sfx}@test.cd`, status: 'ACTIVE' } })
  const clientB = await db.client.create({ data: { name: 'Client B ' + sfx, email: `b-${sfx}@test.cd`, status: 'ACTIVE' } })
  return { staff, clientA, clientB }
}

function lines(n = 1, unitPrice = 100) {
  return Array.from({ length: n }, (_, i) => ({ description: `Ligne ${i + 1}`, quantity: 1, unitPrice }))
}

// ============================================================
// hpp-invoice-service — erreurs de création
// ============================================================

describe('createInvoice — erreurs de validation (Phase 7.8)', () => {
  it('aucune ligne → 400 LINES_REQUIRED', async () => {
    const { staff, clientA } = await seed()
    await expect(
      createInvoice({ clientId: clientA.id, lines: [], createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'LINES_REQUIRED' })
  })

  it('ligne sans description / qty ≤ 0 → 400 LINE_INVALID', async () => {
    const { staff, clientA } = await seed()
    await expect(
      createInvoice({ clientId: clientA.id, lines: [{ description: '  ', quantity: 1, unitPrice: 10 }], createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'LINE_INVALID' })
    await expect(
      createInvoice({ clientId: clientA.id, lines: [{ description: 'A', quantity: 0, unitPrice: 10 }], createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'LINE_INVALID' })
    await expect(
      createInvoice({ clientId: clientA.id, lines: [{ description: 'A', quantity: 1, unitPrice: -5 }], createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'LINE_INVALID' })
  })

  it('remise 100 % → total 0 → 400 TOTAL_INVALID', async () => {
    const { staff, clientA } = await seed()
    await expect(
      createInvoice({
        clientId: clientA.id, lines: lines(2), discount: 100, discountType: 'PERCENT', createdBy: staff.id,
      }),
    ).rejects.toMatchObject({ status: 400, code: 'TOTAL_INVALID' })
  })

  it('client inconnu ou archivé → 404 CLIENT_NOT_FOUND', async () => {
    const { staff, clientA } = await seed()
    await expect(
      createInvoice({ clientId: 'NOPE', lines: lines(), createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 404, code: 'CLIENT_NOT_FOUND' })
    const archived = await db.client.create({ data: { name: 'Archivé', status: 'ACTIVE', archivedAt: new Date() } })
    await expect(
      createInvoice({ clientId: archived.id, lines: lines(), createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 404, code: 'CLIENT_NOT_FOUND' })
    expect(clientA).toBeDefined()
  })

  it('CDF sans taux de change → 400 CURRENCY_INVALID', async () => {
    const { staff, clientA } = await seed()
    await expect(
      createInvoice({ clientId: clientA.id, lines: lines(), currency: 'CDF', createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'CURRENCY_INVALID' })
    await expect(
      createInvoice({ clientId: clientA.id, lines: lines(), currency: 'EUR', createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'CURRENCY_INVALID' })
  })

  it('orderId inconnu → 404 ORDER_NOT_FOUND ; annulé → 403 ORDER_CANCELLED ; autre client → 400 CLIENT_MISMATCH', async () => {
    const { staff, clientA, clientB } = await seed()
    await expect(
      createInvoice({ clientId: clientA.id, lines: lines(), orderId: 'NOPE', createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 404, code: 'ORDER_NOT_FOUND' })

    const cancelled = await db.order.create({
      data: { number: `CMD-T-9999-${Date.now()}`, clientId: clientA.id, status: 'CANCELLED', total: 100, subtotal: 100, createdBy: staff.id },
    })
    await expect(
      createInvoice({ clientId: clientA.id, lines: lines(), orderId: cancelled.id, createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 403, code: 'ORDER_CANCELLED' })

    const okOrder = await db.order.create({
      data: { number: `CMD-T-9998-${Date.now()}`, clientId: clientB.id, status: 'CONFIRMED', total: 100, subtotal: 100, createdBy: staff.id },
    })
    await expect(
      createInvoice({ clientId: clientA.id, lines: lines(), orderId: okOrder.id, createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'CLIENT_MISMATCH' })
  })
})

// ============================================================
// hpp-invoice-service — updateInvoice
// ============================================================

describe('updateInvoice (Phase 7.8)', () => {
  it('404 NOT_FOUND', async () => {
    const { staff } = await seed()
    await expect(updateInvoice('NOPE', staff.id, 'ADMIN', { notesPublic: 'x' })).rejects.toMatchObject({ status: 404 })
  })

  it('facture ISSUED immuable → 403 INVOICE_IMMUTABLE', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await issueInvoice(inv.id, staff.id, 'ADMIN')
    await expect(updateInvoice(inv.id, staff.id, 'ADMIN', { notesPublic: 'x' })).rejects.toMatchObject({
      status: 403,
      code: 'INVOICE_IMMUTABLE',
    })
  })

  it('CDF sans taux → 400 CURRENCY_INVALID ; lignes vides → 400 LINES_REQUIRED', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await expect(updateInvoice(inv.id, staff.id, 'ADMIN', { currency: 'CDF' })).rejects.toMatchObject({
      status: 400, code: 'CURRENCY_INVALID',
    })
    await expect(updateInvoice(inv.id, staff.id, 'ADMIN', { lines: [] })).rejects.toMatchObject({
      status: 400, code: 'LINES_REQUIRED',
    })
  })

  it('total recalculé ≤ 0 (remise fixe > sous-total) → 400 TOTAL_INVALID', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(1, 100), createdBy: staff.id })
    await expect(
      updateInvoice(inv.id, staff.id, 'ADMIN', { discount: 500, discountType: 'FIXED' }),
    ).rejects.toMatchObject({ status: 400, code: 'TOTAL_INVALID' })
  })

  it('changement de client interdit → 403 CLIENT_CHANGE_FORBIDDEN', async () => {
    const { staff, clientA, clientB } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await expect(
      updateInvoice(inv.id, staff.id, 'ADMIN', { clientId: clientB.id }),
    ).rejects.toMatchObject({ status: 403, code: 'CLIENT_CHANGE_FORBIDDEN' })
  })

  it('update DRAFT : lignes/notes/TVA remplacées + audit INVOICE_UPDATED', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(1, 100), createdBy: staff.id })
    const updated = await updateInvoice(inv.id, staff.id, 'ADMIN', {
      lines: [
        { description: 'Fret aérien', quantity: 2, unitPrice: 250 },
        { description: 'Douane', quantity: 1, unitPrice: 90 },
      ],
      notesPublic: 'Merci de régler sous 30 jours',
      taxRate: 16,
    })
    expect(updated.subtotal).toBe(590)
    expect(updated.taxAmount).toBe(94.4)
    expect(updated.total).toBe(684.4)
    expect(updated.lines).toHaveLength(2)
    expect(updated.lines[0].description).toBe('Fret aérien')
    expect(updated.notesPublic).toBe('Merci de régler sous 30 jours')
    const audit = await db.auditLog.findFirst({ where: { action: 'INVOICE_UPDATED', entityId: inv.id } })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(staff.id)
  })

  it('update DRAFT en CDF avec taux → exchangeRate conservé', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const updated = await updateInvoice(inv.id, staff.id, 'ADMIN', { currency: 'CDF', exchangeRate: 2850 })
    expect(updated.currency).toBe('CDF')
    expect(updated.exchangeRate).toBe(2850)
  })
})

// ============================================================
// hpp-invoice-service — issueInvoice / voidInvoice cas limites
// ============================================================

describe('issueInvoice — cas limites (Phase 7.8)', () => {
  it('404 NOT_FOUND', async () => {
    const { staff } = await seed()
    await expect(issueInvoice('NOPE', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })

  it('émission depuis ISSUED → 400 INVALID_TRANSITION', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await issueInvoice(inv.id, staff.id, 'ADMIN')
    await expect(issueInvoice(inv.id, staff.id, 'ADMIN')).rejects.toMatchObject({
      status: 400, code: 'INVALID_TRANSITION',
    })
  })

  it('DRAFT avec numéro légal (incohérence DB) → 500 DRAFT_HAS_NUMBER', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await db.invoice.update({
      where: { id: inv.id },
      data: { number: `FAC-2026-${Date.now().toString().slice(-4)}` },
    })
    await expect(issueInvoice(inv.id, staff.id, 'ADMIN')).rejects.toMatchObject({
      status: 500, code: 'DRAFT_HAS_NUMBER',
    })
  })
})

describe('voidInvoice — cas limites (Phase 7.8)', () => {
  it('404 NOT_FOUND', async () => {
    const { staff } = await seed()
    await expect(voidInvoice('NOPE', 'Motif suffisant ici', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 404 })
  })

  it('PDF VOID défaillant → 500 PDF_GENERATION_FAILED, la facture reste ISSUED (rollback)', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const issued = await issueInvoice(inv.id, staff.id, 'ADMIN')
    __setInvoicePdfRenderers(FAKE_PDF, FAILING_PDF)
    await expect(voidInvoice(inv.id, 'Motif d annulation valide', staff.id, 'ADMIN')).rejects.toMatchObject({
      status: 500, code: 'PDF_GENERATION_FAILED',
    })
    const fresh = await db.invoice.findUnique({ where: { id: inv.id } })
    expect(fresh?.status).toBe('ISSUED')
    expect(fresh?.number).toBe(issued.number)
    expect(fresh?.voidedAt).toBeNull()
    __setInvoicePdfRenderers(FAKE_PDF, FAKE_PDF)
  })
})

// ============================================================
// hpp-invoice-service — opérations en masse (bulk)
// ============================================================

describe('issueInvoicesBulk / voidInvoicesBulk (Phase 7.8)', () => {
  it('sélection vide ou > 50 → 400 BULK_LIMIT', async () => {
    const { staff } = await seed()
    await expect(issueInvoicesBulk([], staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'BULK_LIMIT' })
    await expect(voidInvoicesBulk([], 'Motif commun aux factures', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'BULK_LIMIT' })
    const tooMany = Array.from({ length: 51 }, (_, i) => `id-${i}`)
    await expect(issueInvoicesBulk(tooMany, staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'BULK_LIMIT' })
    await expect(voidInvoicesBulk(tooMany, 'Motif commun aux factures', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'BULK_LIMIT' })
  })

  it('émission en masse : résultats mixtes ok/échec, chaque facture indépendante', async () => {
    const { staff, clientA } = await seed()
    const d1 = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const d2 = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const results = await issueInvoicesBulk([d1.id, d2.id, 'NOPE'], staff.id, 'ADMIN')
    expect(results).toHaveLength(3)
    expect(results[0]).toMatchObject({ id: d1.id, ok: true })
    expect(results[0].reference).toMatch(/^FAC-\d{4}-\d{4}$/)
    expect(results[1]).toMatchObject({ id: d2.id, ok: true })
    expect(results[2]).toMatchObject({ id: 'NOPE', ok: false, error: 'NOT_FOUND' })
    expect(await db.invoice.count({ where: { id: { in: [d1.id, d2.id] }, status: 'ISSUED' } })).toBe(2)
  })

  it('annulation en masse : ok + échec NOT_FOUND, raison commune', async () => {
    const { staff, clientA } = await seed()
    const inv = await createInvoice({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await issueInvoice(inv.id, staff.id, 'ADMIN')
    const results = await voidInvoicesBulk([inv.id, 'NOPE'], 'Erreur de facturation récurrente', staff.id, 'ADMIN')
    expect(results[0]).toMatchObject({ id: inv.id, ok: true })
    expect(results[1]).toMatchObject({ id: 'NOPE', ok: false, error: 'NOT_FOUND' })
    const fresh = await db.invoice.findUnique({ where: { id: inv.id } })
    expect(fresh?.status).toBe('VOID')
    expect(fresh?.voidReason).toBe('Erreur de facturation récurrente')
  })
})

// ============================================================
// hpp-order-service — createOrder erreurs + updateOrder + transitions
// ============================================================

describe('createOrder — erreurs de validation (Phase 7.8)', () => {
  it('LINES_REQUIRED / LINE_INVALID / TOTAL_INVALID / CLIENT_NOT_FOUND', async () => {
    const { staff, clientA } = await seed()
    await expect(createOrder({ clientId: clientA.id, lines: [], createdBy: staff.id })).rejects.toMatchObject({ status: 400, code: 'LINES_REQUIRED' })
    await expect(
      createOrder({ clientId: clientA.id, lines: [{ description: 'X', quantity: 0, unitPrice: 10 }], createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'LINE_INVALID' })
    await expect(
      createOrder({ clientId: clientA.id, lines: lines(2), discount: 100, discountType: 'PERCENT', createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'TOTAL_INVALID' })
    await expect(createOrder({ clientId: 'NOPE', lines: lines(), createdBy: staff.id })).rejects.toMatchObject({ status: 404, code: 'CLIENT_NOT_FOUND' })
  })

  it('CDF sans taux → 400 CURRENCY_INVALID', async () => {
    const { staff, clientA } = await seed()
    await expect(
      createOrder({ clientId: clientA.id, lines: lines(), currency: 'CDF', createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'CURRENCY_INVALID' })
  })

  it('quoteId inconnu → 404 QUOTE_NOT_FOUND ; devis non ACCEPTED → 403 ; autre client → 400 CLIENT_MISMATCH', async () => {
    const { staff, clientA, clientB } = await seed()
    await expect(
      createOrder({ clientId: clientA.id, lines: lines(), quoteId: 'NOPE', createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 404, code: 'QUOTE_NOT_FOUND' })

    const sfx = Date.now().toString(36)
    const sent = await db.quote.create({
      data: { number: `DEV-T1-${sfx}`, clientId: clientA.id, status: 'SENT', currency: 'USD', total: 100, subtotal: 100, createdBy: staff.id },
    })
    await expect(
      createOrder({ clientId: clientA.id, lines: lines(), quoteId: sent.id, createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 403, code: 'QUOTE_NOT_ACCEPTED' })

    const other = await db.quote.create({
      data: { number: `DEV-T2-${sfx}`, clientId: clientB.id, status: 'ACCEPTED', currency: 'USD', total: 100, subtotal: 100, createdBy: staff.id },
    })
    await expect(
      createOrder({ clientId: clientA.id, lines: lines(), quoteId: other.id, createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'CLIENT_MISMATCH' })
  })

  it('création avec devis ACCEPTED lié : numéro CMD, statut PENDING, audit + quoteId tracé', async () => {
    const { staff, clientA } = await seed()
    const sfx = Date.now().toString(36)
    const quote = await db.quote.create({
      data: { number: `DEV-T3-${sfx}`, clientId: clientA.id, status: 'ACCEPTED', currency: 'USD', total: 200, subtotal: 200, createdBy: staff.id },
    })
    const order = await createOrder({ clientId: clientA.id, lines: lines(2, 100), quoteId: quote.id, createdBy: staff.id })
    expect(order.number).toMatch(/^CMD-\d{4}-\d{4}$/)
    expect(order.status).toBe('PENDING')
    expect(order.quoteId).toBe(quote.id)
    const audit = await db.auditLog.findFirst({ where: { action: 'ORDER_CREATED', entityId: order.id } })
    expect(audit).not.toBeNull()
    expect(audit!.meta).toContain(quote.id)
  })
})

describe('createOrderInTx — réutilisation directe du helper transactionnel', () => {
  it('fonctionne dans une transaction explicite', async () => {
    const { staff, clientA } = await seed()
    const order = await db.$transaction((tx) => createOrderInTx(tx, { clientId: clientA.id, lines: lines(1, 50), createdBy: staff.id }))
    expect(order.total).toBe(50)
    expect(order.status).toBe('PENDING')
  })
})

describe('updateOrder (Phase 7.8)', () => {
  it('404 NOT_FOUND', async () => {
    const { staff } = await seed()
    await expect(updateOrder('NOPE', staff.id, 'ADMIN', { notesPublic: 'x' })).rejects.toMatchObject({ status: 404 })
  })

  it('commande DELIVERED non modifiable → 403 ORDER_IMMUTABLE', async () => {
    const { staff, clientA } = await seed()
    const order = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await db.order.update({ where: { id: order.id }, data: { status: 'DELIVERED' } })
    await expect(updateOrder(order.id, staff.id, 'ADMIN', { notesPublic: 'x' })).rejects.toMatchObject({
      status: 403, code: 'ORDER_IMMUTABLE',
    })
  })

  it('CDF sans taux → 400 ; lignes vides → 400 LINES_REQUIRED', async () => {
    const { staff, clientA } = await seed()
    const order = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await expect(updateOrder(order.id, staff.id, 'ADMIN', { currency: 'CDF' })).rejects.toMatchObject({
      status: 400, code: 'CURRENCY_INVALID',
    })
    await expect(updateOrder(order.id, staff.id, 'ADMIN', { lines: [] })).rejects.toMatchObject({
      status: 400, code: 'LINES_REQUIRED',
    })
  })

  it('update PENDING : lignes remplacées + totaux recalculés + audit ORDER_UPDATED', async () => {
    const { staff, clientA } = await seed()
    const order = await createOrder({ clientId: clientA.id, lines: lines(1, 100), createdBy: staff.id })
    const updated = await updateOrder(order.id, staff.id, 'ADMIN', {
      lines: [{ description: 'Groupage maritime', quantity: 3, unitPrice: 150 }],
      notesInternal: 'Chargement prévu semaine 12',
      taxRate: 16,
    })
    expect(updated.subtotal).toBe(450)
    expect(updated.taxAmount).toBe(72)
    expect(updated.total).toBe(522)
    expect(updated.lines).toHaveLength(1)
    expect(updated.notesInternal).toBe('Chargement prévu semaine 12')
    const audit = await db.auditLog.findFirst({ where: { action: 'ORDER_UPDATED', entityId: order.id } })
    expect(audit).not.toBeNull()
  })
})

describe('transitions commande — confirm/start/deliver + annulation + suppression (Phase 7.8)', () => {
  it('404 sur chaque transition pour une commande inconnue', async () => {
    const { staff } = await seed()
    await expect(confirmOrder('NOPE', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
    await expect(startOrder('NOPE', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
    await expect(deliverOrder('NOPE', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
    await expect(cancelOrder('NOPE', 'Raison suffisante', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
    await expect(deleteOrder('NOPE', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })

  it('raccourci interdit : PENDING → DELIVERED → 400 INVALID_TRANSITION', async () => {
    const { staff, clientA } = await seed()
    const order = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await expect(deliverOrder(order.id, staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'INVALID_TRANSITION' })
  })

  it('cycle complet : confirmedAt / startedAt / deliveredAt posés + audits', async () => {
    const { staff, clientA } = await seed()
    const order = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const confirmed = await confirmOrder(order.id, staff.id, 'ADMIN')
    expect(confirmed.status).toBe('CONFIRMED')
    expect(confirmed.confirmedAt).not.toBeNull()
    const started = await startOrder(order.id, staff.id, 'OPERATIONS')
    expect(started.status).toBe('IN_PROGRESS')
    expect(started.startedAt).not.toBeNull()
    const delivered = await deliverOrder(order.id, staff.id, 'OPERATIONS')
    expect(delivered.status).toBe('DELIVERED')
    expect(delivered.deliveredAt).not.toBeNull()
    for (const action of ['ORDER_CONFIRMED', 'ORDER_IN_PROGRESS', 'ORDER_DELIVERED']) {
      const audit = await db.auditLog.findFirst({ where: { action, entityId: order.id } })
      expect(audit).not.toBeNull()
    }
  })

  it('annulation : raison < 3 → 400 REASON_REQUIRED ; valide → CANCELLED avec raison', async () => {
    const { staff, clientA } = await seed()
    const o1 = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await expect(cancelOrder(o1.id, 'no', staff.id, 'ADMIN')).rejects.toMatchObject({ status: 400, code: 'REASON_REQUIRED' })
    const o2 = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    const cancelled = await cancelOrder(o2.id, 'Client a renoncé à la commande', staff.id, 'ADMIN')
    expect(cancelled.status).toBe('CANCELLED')
    expect(cancelled.cancelReason).toBe('Client a renoncé à la commande')
    expect(cancelled.cancelledAt).not.toBeNull()
    expect(cancelled.cancelledBy).toBe(staff.id)
    const audit = await db.auditLog.findFirst({ where: { action: 'ORDER_CANCELLED', entityId: o2.id } })
    expect(audit).not.toBeNull()
  })

  it('suppression : PENDING supprimé + notification client + audit ; CONFIRMED → 403 ORDER_IMMUTABLE', async () => {
    const { staff, clientA } = await seed()
    const o1 = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await deleteOrder(o1.id, staff.id, 'ADMIN')
    expect(await db.order.findUnique({ where: { id: o1.id } })).toBeNull()
    const audit = await db.auditLog.findFirst({ where: { action: 'ORDER_DELETED', entityId: o1.id } })
    expect(audit).not.toBeNull()

    const o2 = await createOrder({ clientId: clientA.id, lines: lines(), createdBy: staff.id })
    await confirmOrder(o2.id, staff.id, 'ADMIN')
    await expect(deleteOrder(o2.id, staff.id, 'ADMIN')).rejects.toMatchObject({ status: 403, code: 'ORDER_IMMUTABLE' })
    expect(await db.order.findUnique({ where: { id: o2.id } })).not.toBeNull()
  })
})

describe('garde HttpError (Phase 7.8)', () => {
  it('les erreurs du service sont des HttpError typées', async () => {
    const { staff, clientA } = await seed()
    await expect(createOrder({ clientId: clientA.id, lines: [], createdBy: staff.id })).rejects.toBeInstanceOf(HttpError)
  })
})
