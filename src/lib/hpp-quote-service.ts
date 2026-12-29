/**
 * Service devis (Phase 3 §3.1-3.4) — transitions, PDF figé à SENT, conversion commande.
 * Toutes les mutations passent par ici (routes = RBAC + validation + délégation).
 * Immuabilité : après SENT, lignes/client/montants JAMAIS modifiables (interdit 36).
 */
import { randomUUID } from 'crypto'
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { assertQuoteTransition } from '@/lib/hpp-commerce-transitions'
import { computeTotals, validateCurrency, round2 } from '@/lib/hpp-currency'
import { nextSequenceInTx, formatNumber } from '@/lib/hpp-sequence'
import { writeAuditLog } from '@/lib/hpp-audit'
import { notifySafe, notifyStaff, notifyStaffSafe } from '@/lib/hpp-notify'
import { prewarmCompanyCache } from '@/lib/hpp-company-settings'
import { prewarmDocumentContext, resolveDocumentContext, type DocumentContext } from '@/lib/hpp-document-templates'
import { renderQuotePdf } from '@/lib/hpp-pdf'
import { uploadsRoot, writeFrozenPdf } from '@/lib/hpp-storage'
import type { Prisma } from '@prisma/client'

// Seam de test (même principe que invoice-service) : injection générateur défaillant
// pour prouver le rollback DRAFT→SENT sans générer de vrais PDF en masse.
let quotePdfRenderer: typeof renderQuotePdf = renderQuotePdf
export function __setQuotePdfRenderer(fn: typeof renderQuotePdf | null) {
  quotePdfRenderer = fn ?? renderQuotePdf
}

type Tx = Prisma.TransactionClient

export interface LinePayload {
  description: string
  quantity: number
  unitPrice: number
}

export interface CreateQuoteInput {
  clientId: string
  lines: LinePayload[]
  discount?: number
  discountType?: 'PERCENT' | 'FIXED' | null
  taxRate?: number
  currency?: string
  exchangeRate?: number | null
  notesInternal?: string | null
  notesPublic?: string | null
  validityDays?: number
  createdBy: string
}

/** Lignes normalisées + totaux calculés (source unique de calcul). */
function normalizeLines(lines: LinePayload[]) {
  return lines.map((l, i) => ({
    description: l.description.trim(),
    quantity: round2(l.quantity),
    unitPrice: round2(l.unitPrice),
    total: round2(round2(l.quantity) * round2(l.unitPrice)),
    position: i,
  }))
}

const QUOTE_INCLUDE = {
  client: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, country: true, nif: true, rccm: true } },
  lines: { orderBy: { position: 'asc' as const } },
} satisfies Prisma.QuoteInclude

/** Création DRAFT — numéro DEV-YYYY-NNNN attribué à la création (spec §3.2). */
export async function createQuote(input: CreateQuoteInput) {
  const currency = input.currency ?? 'USD'
  validateCurrency(currency, input.exchangeRate)
  const norm = normalizeLines(input.lines)
  if (norm.length === 0) throw new HttpError(400, 'LINES_REQUIRED', 'Au moins une ligne est requise')
  if (norm.some((l) => !l.description || l.quantity <= 0 || l.unitPrice < 0)) {
    throw new HttpError(400, 'LINE_INVALID', 'Chaque ligne requiert une description, une quantité > 0 et un prix unitaire ≥ 0')
  }
  const totals = computeTotals(norm, input.discount ?? 0, (input.discountType ?? null) as "PERCENT" | "FIXED" | null, input.taxRate ?? 0)
  if (totals.total <= 0) throw new HttpError(400, 'TOTAL_INVALID', 'Le montant total doit être > 0')
  const validityDays = input.validityDays ?? 30
  if (![7, 15, 30, 60, 90].includes(validityDays)) throw new HttpError(400, 'VALIDITY_INVALID', 'Validité autorisée : 7/15/30/60/90 jours')
  const client = await db.client.findUnique({ where: { id: input.clientId }, select: { id: true, archivedAt: true } })
  if (!client || client.archivedAt) throw new HttpError(404, 'CLIENT_NOT_FOUND', 'Client introuvable ou archivé')

  return db.$transaction(async (tx) => {
    const { seq, year } = await nextSequenceInTx(tx, 'DEV')
    const number = formatNumber('DEV', year, seq)
    const now = new Date()
    const quote = await tx.quote.create({
      data: {
        number,
        clientId: input.clientId,
        status: 'DRAFT',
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
        validityDays,
        expiresAt: new Date(now.getTime() + validityDays * 24 * 3600 * 1000),
        createdBy: input.createdBy,
        lines: { create: norm },
      },
      include: QUOTE_INCLUDE,
    })
    await tx.auditLog.create({
      data: {
        actorId: input.createdBy, action: 'QUOTE_CREATED', entity: 'Quote', entityId: quote.id,
        meta: JSON.stringify({ number, total: totals.total, currency, lines: norm.length }),
      },
    })
    return quote
  })
}

/** Modification — DRAFT uniquement (interdit 36). */
export async function updateQuote(id: string, actorId: string, patch: Partial<CreateQuoteInput> & { validityDays?: number }) {
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findUnique({ where: { id }, include: { lines: true } })
    if (!q) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    if (q.status !== 'DRAFT') throw new HttpError(403, 'QUOTE_IMMUTABLE', 'Seul un devis DRAFT peut être modifié')
    const currency = patch.currency ?? q.currency
    validateCurrency(currency, patch.exchangeRate ?? q.exchangeRate)
    const lines = patch.lines ? normalizeLines(patch.lines) : q.lines.map((l, i) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total, position: i }))
    if (lines.length === 0) throw new HttpError(400, 'LINES_REQUIRED', 'Au moins une ligne est requise')
    const totals = computeTotals(lines, patch.discount ?? q.discount, ((patch.discountType ?? q.discountType) as 'PERCENT' | 'FIXED' | null), patch.taxRate ?? q.taxRate)
    if (totals.total <= 0) throw new HttpError(400, 'TOTAL_INVALID', 'Le montant total doit être > 0')
    const validityDays = patch.validityDays ?? q.validityDays
    if (![7, 15, 30, 60, 90].includes(validityDays)) throw new HttpError(400, 'VALIDITY_INVALID', 'Validité autorisée : 7/15/30/60/90 jours')

    await tx.quoteLine.deleteMany({ where: { quoteId: id } })
    const updated = await tx.quote.update({
      where: { id },
      data: {
        clientId: patch.clientId ?? q.clientId,
        currency,
        exchangeRate: currency === 'CDF' ? (patch.exchangeRate ?? q.exchangeRate) : (patch.exchangeRate ?? null),
        subtotal: totals.subtotal,
        discount: patch.discount ?? q.discount,
        discountType: patch.discountType ?? q.discountType,
        taxRate: patch.taxRate ?? q.taxRate,
        taxAmount: totals.taxAmount,
        total: totals.total,
        notesInternal: patch.notesInternal ?? q.notesInternal,
        notesPublic: patch.notesPublic ?? q.notesPublic,
        validityDays,
        expiresAt: new Date(q.createdAt.getTime() + validityDays * 24 * 3600 * 1000),
        lines: { create: lines },
      },
      include: QUOTE_INCLUDE,
    })
    await tx.auditLog.create({
      data: { actorId, action: 'QUOTE_UPDATED', entity: 'Quote', entityId: id, meta: JSON.stringify({ number: q.number, total: totals.total }) },
    })
    return updated
  })
}

const PDF_INCLUDE = {
  client: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, country: true, nif: true, rccm: true } },
  lines: { orderBy: { position: 'asc' as const } },
} satisfies Prisma.QuoteInclude

/**
 * Envoi DRAFT → SENT : PDF FIGÉ (uuid) + pdfHash + sentAt + notification client + audit.
 * Transaction atomique : échec PDF ⇒ rollback ⇒ reste DRAFT.
 */
export async function sendQuote(id: string, actorId: string, actorRole: string) {
  // Phase 7.5 : pré-chauffe le cache société hors tx (rendu PDF imbriqué + verrou SQLite)
  await prewarmCompanyCache()
  // Phase 8A : contexte template résolu hors tx — fallback strict sans template ACTIVE
  await prewarmDocumentContext('QUOTE')
  const docCtx: DocumentContext | null = await resolveDocumentContext('QUOTE')
  return db.$transaction(
    async (tx) => {
    const q = await tx.quote.findUnique({ where: { id }, include: PDF_INCLUDE })
    if (!q) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    assertQuoteTransition(q.status, 'SENT')

    const pdf = await quotePdfRenderer({
      number: q.number, status: 'SENT', currency: q.currency, exchangeRate: q.exchangeRate,
      lines: q.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total })),
      subtotal: q.subtotal, discountAmount: q.discount > 0 ? round2(q.discountType === 'PERCENT' ? (q.subtotal * q.discount) / 100 : q.discount) : 0,
      taxAmount: q.taxAmount, total: q.total,
      notesPublic: q.notesPublic, expiresAt: q.expiresAt, issuedOn: new Date(), client: q.client,
    }, docCtx)
    // pdfPath stocké AVEC le préfixe `uploads/` ; le fichier est écrit sous uploadsRoot()
    const pdfRel = `${q.clientId}/quote/${randomUUID()}.pdf`
    const pdfPathStored = `uploads/${pdfRel}`
    const frozen = writeFrozenPdf(uploadsRoot(), pdfRel, pdf)

    const updated = await tx.quote.update({
      where: { id },
      data: { status: 'SENT', sentAt: new Date(), pdfPath: pdfPathStored, pdfHash: frozen.sha256 },
      include: QUOTE_INCLUDE,
    })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'QUOTE_SENT', entity: 'Quote', entityId: id, meta: JSON.stringify({ number: q.number, pdfPath: frozen.relPath, pdfHash: frozen.sha256 }) },
    })
    if (q.client.email) {
      await tx.notification.create({
        data: {
          clientId: q.clientId,
          type: 'QUOTE_SENT',
          title: `Nouveau devis ${q.number}`,
          body: `Un devis de ${q.total} ${q.currency} vous a été envoyé — valable jusqu'au ${q.expiresAt?.toISOString().slice(0, 10)}`,
          meta: JSON.stringify({ quoteId: id }),
        },
      })
      await tx.notification.create({
        data: {
          clientId: q.clientId,
          type: 'QUOTE_SENT', channel: 'EMAIL', deliveryStatus: 'PENDING',
          title: `Nouveau devis ${q.number}`,
          body: `Un devis de ${q.total} ${q.currency} vous a été envoyé — valable jusqu'au ${q.expiresAt?.toISOString().slice(0, 10)}`,
          meta: JSON.stringify({ quoteId: id, to: q.client.email }),
        },
      })
    }
    return updated
    },
    { timeout: 20000, maxWait: 10000 }, // PDF généré DANS la transaction (§7.1) — timeout étendu
  )
}

/** Acceptation — SENT → ACCEPTED. Client : seulement si non expiré. Staff : override autorisé. */
export async function acceptQuote(id: string, actorId: string, actorRole: string, opts: { byClient?: boolean } = {}) {
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findUnique({ where: { id } })
    if (!q) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    assertQuoteTransition(q.status, 'ACCEPTED')
    if (q.status === 'SENT' && q.expiresAt && q.expiresAt.getTime() < Date.now()) {
      if (opts.byClient) throw new HttpError(403, 'QUOTE_EXPIRED', 'Ce devis a expiré — contactez HPP')
      // staff override : acceptation manuelle explicite autorisée, tracée
    }
    const updated = await tx.quote.update({
      where: { id },
      data: { status: 'ACCEPTED', acceptedAt: new Date(), acceptedBy: opts.byClient ? 'CLIENT' : actorId },
    })
    await tx.auditLog.create({
      data: {
        actorId: opts.byClient ? null : actorId, actorRole, action: opts.byClient ? 'PORTAL_QUOTE_ACCEPTED' : 'QUOTE_ACCEPTED',
        entity: 'Quote', entityId: id, meta: JSON.stringify({ number: q.number, by: opts.byClient ? 'CLIENT' : actorRole }),
      },
    })
    return { updated, number: q.number, total: q.total, currency: q.currency, byClient: !!opts.byClient }
  }).then(({ updated, number, total, currency, byClient }) => {
    // Notification staff HORS transaction (deadlock sinon — helpers sur connexion globale)
    void notifyStaffSafe({
      type: 'QUOTE_ACCEPTED',
      title: byClient ? `Client — devis ${number} accepté` : `Devis ${number} accepté`,
      body: `${byClient ? 'Le client a accepté' : 'Acceptation manuelle de'} le devis ${number} (${total} ${currency}).`,
      meta: { quoteId: id },
    })
    return updated
  })
}

/** Refus — SENT → REFUSED (raison obligatoire). */
export async function refuseQuote(id: string, reason: string, actorId: string | null, actorRole: string, opts: { byClient?: boolean } = {}) {
  const clean = reason.trim()
  if (clean.length < 3 || clean.length > 500) throw new HttpError(400, 'REASON_REQUIRED', 'Motif requis (3-500 caractères)')
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findUnique({ where: { id } })
    if (!q) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    assertQuoteTransition(q.status, 'REFUSED')
    const updated = await tx.quote.update({
      where: { id },
      data: { status: 'REFUSED', refusedAt: new Date(), refusedReason: clean },
    })
    await tx.auditLog.create({
      data: {
        actorId, actorRole, action: opts.byClient ? 'PORTAL_QUOTE_REFUSED' : 'QUOTE_REFUSED',
        entity: 'Quote', entityId: id, meta: JSON.stringify({ number: q.number, reason: clean }),
      },
    })
    return { updated, number: q.number }
  }).then(({ updated, number }) => {
    void notifyStaffSafe({ type: 'QUOTE_REFUSED', title: `Devis ${number} refusé`, body: `Le client a refusé le devis ${number} — motif : ${clean}`, meta: { quoteId: id } })
    return updated
  })
}

/** Annulation — DRAFT|SENT → CANCELLED (raison obligatoire). */
export async function cancelQuote(id: string, reason: string, actorId: string, actorRole: string) {
  const clean = reason.trim()
  if (clean.length < 3 || clean.length > 500) throw new HttpError(400, 'REASON_REQUIRED', 'Motif requis (3-500 caractères)')
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findUnique({ where: { id } })
    if (!q) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    assertQuoteTransition(q.status, 'CANCELLED')
    const updated = await tx.quote.update({
      where: { id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: actorId, cancelReason: clean },
    })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'QUOTE_CANCELLED', entity: 'Quote', entityId: id, meta: JSON.stringify({ number: q.number, reason: clean }) },
    })
    return updated
  })
}

/**
 * Relance — SENT|EXPIRED → SENT : prolonge la validité + re-notification.
 * Le PDF figé existant est CONSERVÉ (immuabilité après SENT — §3.16).
 */
export async function resendQuote(id: string, actorId: string, actorRole: string) {
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findUnique({ where: { id } })
    if (!q) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    if (!['SENT', 'EXPIRED'].includes(q.status)) {
      throw new HttpError(400, 'INVALID_TRANSITION', `Relance impossible depuis ${q.status}`)
    }
    const expiresAt = new Date(Date.now() + q.validityDays * 24 * 3600 * 1000)
    const updated = await tx.quote.update({
      where: { id },
      data: { status: 'SENT', sentAt: new Date(), expiresAt },
      include: QUOTE_INCLUDE,
    })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'QUOTE_RESENT', entity: 'Quote', entityId: id, meta: JSON.stringify({ number: q.number, newExpiresAt: expiresAt.toISOString() }) },
    })
    return { updated, clientId: q.clientId, number: q.number, total: q.total, currency: q.currency, expiresAt }
  }).then(({ updated, clientId, number, total, currency, expiresAt }) => {
    void notifySafe({
      clientId, type: 'QUOTE_SENT',
      title: `Devis ${number} relancé`, body: `Le devis ${number} (${total} ${currency}) a été relancé — valable jusqu'au ${expiresAt.toISOString().slice(0, 10)}`,
      meta: { quoteId: id },
    })
    return updated
  })
}

/** Duplication — tout statut → nouveau DRAFT avec mêmes lignes, nouveau numéro DEV. */
export async function duplicateQuote(id: string, actorId: string) {
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findUnique({ where: { id }, include: { lines: { orderBy: { position: 'asc' } } } })
    if (!q) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    const { seq, year } = await nextSequenceInTx(tx, 'DEV')
    const number = formatNumber('DEV', year, seq)
    const created = await tx.quote.create({
      data: {
        number,
        clientId: q.clientId,
        status: 'DRAFT',
        currency: q.currency,
        exchangeRate: q.exchangeRate,
        subtotal: q.subtotal,
        discount: q.discount,
        discountType: q.discountType,
        taxRate: q.taxRate,
        taxAmount: q.taxAmount,
        total: q.total,
        notesInternal: q.notesInternal,
        notesPublic: q.notesPublic,
        validityDays: q.validityDays,
        expiresAt: new Date(Date.now() + q.validityDays * 24 * 3600 * 1000),
        createdBy: actorId,
        lines: { create: q.lines.map((l, i) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total, position: i })) },
      },
      include: QUOTE_INCLUDE,
    })
    await tx.auditLog.create({
      data: { actorId, action: 'QUOTE_DUPLICATED', entity: 'Quote', entityId: created.id, meta: JSON.stringify({ from: q.number, to: number }) },
    })
    return created
  })
}

/** Conversion en commande — ACCEPTED uniquement (interdit 42). Délègue à l'order-service. */
export async function convertQuoteToOrder(id: string, actorId: string, actorRole: string, patch?: { lines?: LinePayload[] }) {
  const q = await db.quote.findUnique({ where: { id }, include: { lines: { orderBy: { position: 'asc' } } } })
  if (!q) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
  if (q.status !== 'ACCEPTED') throw new HttpError(403, 'QUOTE_NOT_ACCEPTED', 'Seul un devis ACCEPTED peut être converti en commande')
  const { createOrderInTx } = await import('@/lib/hpp-order-service')
  const order = await db.$transaction(async (tx) => {
    const created = await createOrderInTx(tx, {
      clientId: q.clientId,
      quoteId: q.id,
      lines: patch?.lines ?? q.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice })),
      discount: q.discount, discountType: (q.discountType as 'PERCENT' | 'FIXED' | null), taxRate: q.taxRate,
      currency: q.currency, exchangeRate: q.exchangeRate,
      notesInternal: q.notesInternal, notesPublic: q.notesPublic,
      createdBy: actorId,
    })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'QUOTE_CONVERTED_TO_ORDER', entity: 'Quote', entityId: id, meta: JSON.stringify({ number: q.number, orderNumber: created.number }) },
    })
    return created
  })
  await writeAuditLog({ actorId, actorRole, action: 'ORDER_CREATED', entity: 'Order', entityId: order.id, meta: { sourceQuoteId: id, number: order.number } })
  return order
}

/** Suppression — DRAFT uniquement (hard delete autorisé en DRAFT, sinon 403). */
export async function deleteQuote(id: string, actorId: string, actorRole: string) {
  const q = await db.quote.findUnique({ where: { id } })
  if (!q) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
  if (q.status !== 'DRAFT') throw new HttpError(403, 'QUOTE_IMMUTABLE', 'Seul un devis DRAFT peut être supprimé (sinon annulation)')
  await db.$transaction(async (tx) => {
    await tx.quote.delete({ where: { id } })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'QUOTE_DELETED', entity: 'Quote', entityId: id, meta: JSON.stringify({ number: q.number }) },
    })
  })
}

/** Expiration automatique (cron 08:00) — SENT + expiresAt < now → EXPIRED + notification staff. */
export async function expireDueQuotes(now = new Date()): Promise<{ expired: string[]; expiringSoon: string[] }> {
  const expired: string[] = []
  const expiringSoon: string[] = []
  const due = await db.quote.findMany({
    where: { status: 'SENT', expiresAt: { lt: now } },
    select: { id: true, number: true, clientId: true, total: true, currency: true },
  })
  for (const q of due) {
    await db.$transaction(async (tx) => {
      // Re-check dans la tx (pas de course avec resend/accept)
      const fresh = await tx.quote.findUnique({ where: { id: q.id }, select: { status: true, expiresAt: true } })
      if (!fresh || fresh.status !== 'SENT' || !fresh.expiresAt || fresh.expiresAt.getTime() >= now.getTime()) return
      await tx.quote.update({ where: { id: q.id }, data: { status: 'EXPIRED' } })
      await tx.auditLog.create({
        data: { action: 'QUOTE_EXPIRED', entity: 'Quote', entityId: q.id, meta: JSON.stringify({ number: q.number, expiresAt: fresh.expiresAt.toISOString() }) },
      })
      expired.push(q.number)
    })
  }
  if (expired.length > 0) {
    await notifyStaff({
      type: 'QUOTE_EXPIRED', title: `${expired.length} devis expirés`,
      body: `Devis automatiquement expirés : ${expired.join(', ')}`, meta: { expired },
    })
  }
  const soon = await db.quote.findMany({
    where: { status: 'SENT', expiresAt: { gte: now, lte: new Date(now.getTime() + 3 * 24 * 3600 * 1000) } },
    select: { id: true, number: true },
  })
  for (const q of soon) {
    expiringSoon.push(q.number)
    await notifyStaff({ type: 'QUOTE_EXPIRING', title: `Devis ${q.number} expire dans 3 jours`, body: `Le devis ${q.number} arrive à échéance — relancer le client ?`, meta: { quoteId: q.id } })
  }
  return { expired, expiringSoon }
}
