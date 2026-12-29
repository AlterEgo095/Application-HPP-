/**
 * Service commandes (Phase 3 §3.5-3.8) — création (depuis devis ou manuelle),
 * transitions PENDING → CONFIRMED → IN_PROGRESS → DELIVERED, annulation.
 */
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { assertOrderTransition } from '@/lib/hpp-commerce-transitions'
import { computeTotals, validateCurrency, round2 } from '@/lib/hpp-currency'
import { nextSequenceInTx, formatNumber } from '@/lib/hpp-sequence'
import { notify } from '@/lib/hpp-notify'
import type { Prisma } from '@prisma/client'

type Tx = Prisma.TransactionClient

export interface LinePayload {
  description: string
  quantity: number
  unitPrice: number
}

export interface CreateOrderInput {
  clientId: string
  quoteId?: string | null
  lines: LinePayload[]
  discount?: number
  discountType?: 'PERCENT' | 'FIXED' | null
  taxRate?: number
  currency?: string
  exchangeRate?: number | null
  notesInternal?: string | null
  notesPublic?: string | null
  createdBy: string
}

const ORDER_INCLUDE = {
  client: { select: { id: true, name: true, email: true, phone: true } },
  quote: { select: { id: true, number: true, status: true } },
  lines: { orderBy: { position: 'asc' as const } },
} satisfies Prisma.OrderInclude

function normalizeLines(lines: LinePayload[]) {
  return lines.map((l, i) => ({
    description: l.description.trim(),
    quantity: round2(l.quantity),
    unitPrice: round2(l.unitPrice),
    total: round2(round2(l.quantity) * round2(l.unitPrice)),
    position: i,
  }))
}

/** Création TRANSACTIONNELLE partagée (création directe + conversion devis). */
export async function createOrderInTx(tx: Tx, input: CreateOrderInput) {
  const currency = input.currency ?? 'USD'
  validateCurrency(currency, input.exchangeRate)
  const norm = normalizeLines(input.lines)
  if (norm.length === 0) throw new HttpError(400, 'LINES_REQUIRED', 'Au moins une ligne est requise')
  if (norm.some((l) => !l.description || l.quantity <= 0 || l.unitPrice < 0)) {
    throw new HttpError(400, 'LINE_INVALID', 'Chaque ligne requiert une description, une quantité > 0 et un prix unitaire ≥ 0')
  }
  const totals = computeTotals(norm, input.discount ?? 0, (input.discountType ?? null) as "PERCENT" | "FIXED" | null, input.taxRate ?? 0)
  if (totals.total <= 0) throw new HttpError(400, 'TOTAL_INVALID', 'Le montant total doit être > 0')
  const client = await tx.client.findUnique({ where: { id: input.clientId }, select: { id: true, archivedAt: true } })
  if (!client || client.archivedAt) throw new HttpError(404, 'CLIENT_NOT_FOUND', 'Client introuvable ou archivé')
  if (input.quoteId) {
    const q = await tx.quote.findUnique({ where: { id: input.quoteId }, select: { id: true, status: true, clientId: true, number: true } })
    if (!q) throw new HttpError(404, 'QUOTE_NOT_FOUND', 'Devis source introuvable')
    if (q.status !== 'ACCEPTED') throw new HttpError(403, 'QUOTE_NOT_ACCEPTED', 'Seul un devis ACCEPTED peut être lié à une commande')
    if (q.clientId !== input.clientId) throw new HttpError(400, 'CLIENT_MISMATCH', 'Le devis appartient à un autre client')
  }
  const { seq, year } = await nextSequenceInTx(tx, 'CMD')
  const number = formatNumber('CMD', year, seq)
  const order = await tx.order.create({
    data: {
      number,
      clientId: input.clientId,
      quoteId: input.quoteId ?? null,
      status: 'PENDING',
      currency,
      exchangeRate: currency === 'CDF' ? input.exchangeRate! : (input.exchangeRate ?? null),
      subtotal: totals.subtotal,
      discount: input.discount ?? 0,
      discountType: input.discountType ?? null,
      taxRate: input.taxRate ?? 0,
      taxAmount: totals.taxAmount,
      total: totals.total,
      notesInternal: input.notesInternal ?? null,
      notesPublic: input.notesPublic ?? null,
      createdBy: input.createdBy,
      lines: { create: norm },
    },
    include: ORDER_INCLUDE,
  })
  await tx.auditLog.create({
    data: {
      actorId: input.createdBy, action: 'ORDER_CREATED', entity: 'Order', entityId: order.id,
      meta: JSON.stringify({ number, total: totals.total, currency, sourceQuoteId: input.quoteId ?? null }),
    },
  })
  return order
}

/** Création manuelle (sans devis ou avec devis ACCEPTED pré-vérifié). */
export async function createOrder(input: CreateOrderInput) {
  return db.$transaction((tx) => createOrderInTx(tx, input))
}

/** Modification — PENDING ou CONFIRMED uniquement. */
export async function updateOrder(id: string, actorId: string, actorRole: string, patch: Partial<CreateOrderInput>) {
  return db.$transaction(async (tx) => {
    const o = await tx.order.findUnique({ where: { id }, include: { lines: true } })
    if (!o) throw new HttpError(404, 'NOT_FOUND', 'Commande introuvable')
    if (!['PENDING', 'CONFIRMED'].includes(o.status)) {
      throw new HttpError(403, 'ORDER_IMMUTABLE', `Commande ${o.status} non modifiable`)
    }
    const currency = patch.currency ?? o.currency
    validateCurrency(currency, patch.exchangeRate ?? o.exchangeRate)
    const lines = patch.lines ? normalizeLines(patch.lines) : o.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total, position: l.position }))
    if (lines.length === 0) throw new HttpError(400, 'LINES_REQUIRED', 'Au moins une ligne est requise')
    const totals = computeTotals(lines, patch.discount ?? o.discount, ((patch.discountType ?? o.discountType) as 'PERCENT' | 'FIXED' | null), patch.taxRate ?? o.taxRate)
    await tx.orderLine.deleteMany({ where: { orderId: id } })
    const updated = await tx.order.update({
      where: { id },
      data: {
        currency,
        exchangeRate: currency === 'CDF' ? (patch.exchangeRate ?? o.exchangeRate) : (patch.exchangeRate ?? null),
        subtotal: totals.subtotal,
        discount: patch.discount ?? o.discount,
        discountType: patch.discountType ?? o.discountType,
        taxRate: patch.taxRate ?? o.taxRate,
        taxAmount: totals.taxAmount,
        total: totals.total,
        notesInternal: patch.notesInternal ?? o.notesInternal,
        notesPublic: patch.notesPublic ?? o.notesPublic,
        lines: { create: lines },
      },
      include: ORDER_INCLUDE,
    })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'ORDER_UPDATED', entity: 'Order', entityId: id, meta: JSON.stringify({ number: o.number, total: totals.total }) },
    })
    return updated
  })
}

/** Transition générique confirm/start/deliver avec dates dédiées. */
async function transitionOrder(id: string, to: string, actorId: string, actorRole: string, dateField?: 'confirmedAt' | 'startedAt' | 'deliveredAt') {
  return db.$transaction(async (tx) => {
    const o = await tx.order.findUnique({ where: { id } })
    if (!o) throw new HttpError(404, 'NOT_FOUND', 'Commande introuvable')
    assertOrderTransition(o.status, to)
    const data: Record<string, unknown> = { status: to }
    if (dateField) data[dateField] = new Date()
    const updated = await tx.order.update({ where: { id }, data, include: ORDER_INCLUDE })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: `ORDER_${to}`, entity: 'Order', entityId: id, meta: JSON.stringify({ number: o.number, from: o.status, to }) },
    })
    return updated
  })
}

export const confirmOrder = (id: string, actorId: string, actorRole: string) => transitionOrder(id, 'CONFIRMED', actorId, actorRole, 'confirmedAt')
export const startOrder = (id: string, actorId: string, actorRole: string) => transitionOrder(id, 'IN_PROGRESS', actorId, actorRole, 'startedAt')
export const deliverOrder = (id: string, actorId: string, actorRole: string) => transitionOrder(id, 'DELIVERED', actorId, actorRole, 'deliveredAt')

/** Annulation — PENDING|CONFIRMED|IN_PROGRESS → CANCELLED (raison obligatoire). */
export async function cancelOrder(id: string, reason: string, actorId: string, actorRole: string) {
  const clean = reason.trim()
  if (clean.length < 3 || clean.length > 500) throw new HttpError(400, 'REASON_REQUIRED', 'Motif requis (3-500 caractères)')
  return db.$transaction(async (tx) => {
    const o = await tx.order.findUnique({ where: { id } })
    if (!o) throw new HttpError(404, 'NOT_FOUND', 'Commande introuvable')
    assertOrderTransition(o.status, 'CANCELLED')
    const updated = await tx.order.update({
      where: { id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: actorId, cancelReason: clean },
      include: ORDER_INCLUDE,
    })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'ORDER_CANCELLED', entity: 'Order', entityId: id, meta: JSON.stringify({ number: o.number, reason: clean }) },
    })
    return updated
  })
}

/** Suppression — PENDING uniquement (hard delete). */
export async function deleteOrder(id: string, actorId: string, actorRole: string) {
  const o = await db.order.findUnique({ where: { id }, select: { id: true, number: true, status: true, clientId: true } })
  if (!o) throw new HttpError(404, 'NOT_FOUND', 'Commande introuvable')
  if (o.status !== 'PENDING') throw new HttpError(403, 'ORDER_IMMUTABLE', 'Seule une commande PENDING peut être supprimée')
  await db.$transaction(async (tx) => {
    await tx.order.delete({ where: { id } })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'ORDER_DELETED', entity: 'Order', entityId: id, meta: JSON.stringify({ number: o.number }) },
    })
  })
  await notify({
    clientId: o.clientId, type: 'ORDER_UPDATED',
    title: 'Commande supprimée', body: `La commande ${o.number} a été supprimée (brouillon).`, meta: { orderId: id },
  })
}
