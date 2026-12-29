/**
 * Service factures (Phase 3 §3.9-3.10 + §7.1-7.3) — CRITIQUE LÉGAL.
 * - D-P3-1 : numéro FAC-YYYY-NNNN attribué UNIQUEMENT à l'émission ISSUED, en transaction
 *   (échec PDF ⇒ rollback ⇒ aucun numéro consommé). DRAFT = draftRef `DRAFT-<uuid>`.
 * - Immuabilité ISSUED : PATCH/DELETE/régénération → 403 INVOICE_IMMUTABLE (interdits 25-27/37).
 * - D-P3-2 : VOID refusé si paiements liés (annuler les paiements d'abord).
 * - D-P3-4 : PDF original conservé + PDF VOID séparé avec bandeau ANNULÉE.
 * - amountPaid = SOMME des paiements COMPLETED uniquement (interdit 33) — recalcul à chaque paiement.
 */
import { randomUUID } from 'crypto'
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { assertInvoiceTransition, assertInvoiceMutable } from '@/lib/hpp-commerce-transitions'
import { computeTotals, validateCurrency, round2 } from '@/lib/hpp-currency'
import { nextSequenceInTx, formatNumber } from '@/lib/hpp-sequence'
import { notify, notifySafe, notifyStaff, notifyStaffSafe } from '@/lib/hpp-notify'
import { prewarmCompanyCache } from '@/lib/hpp-company-settings'
import { prewarmDocumentContext, resolveDocumentContext, type DocumentContext } from '@/lib/hpp-document-templates'
import { renderInvoicePdf, renderVoidInvoicePdf } from '@/lib/hpp-pdf'
import { invoicesRoot, writeFrozenPdf } from '@/lib/hpp-storage'
import type { Prisma, Invoice } from '@prisma/client'

// Seam de test : permet d'injecter un générateur défaillant pour prouver le ROLLBACK légal
// (échec PDF ⇒ aucun numéro consommé). En production, toujours renderInvoicePdf réel.
let issuePdfRenderer: typeof renderInvoicePdf = renderInvoicePdf
let voidPdfRenderer: typeof renderVoidInvoicePdf = renderVoidInvoicePdf
export function __setInvoicePdfRenderers(issue: typeof renderInvoicePdf | null, voidFn?: typeof renderVoidInvoicePdf | null) {
  issuePdfRenderer = issue ?? renderInvoicePdf
  if (voidFn !== undefined) voidPdfRenderer = voidFn ?? renderVoidInvoicePdf
}

type Tx = Prisma.TransactionClient

export interface LinePayload {
  description: string
  quantity: number
  unitPrice: number
}

export interface CreateInvoiceInput {
  clientId: string
  orderId?: string | null
  lines: LinePayload[]
  discount?: number
  discountType?: 'PERCENT' | 'FIXED' | null
  taxRate?: number
  currency?: string
  exchangeRate?: number | null
  notesInternal?: string | null
  notesPublic?: string | null
  dueAt?: Date | null
  createdBy: string
}

const INVOICE_INCLUDE = {
  client: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, country: true, nif: true, rccm: true } },
  order: { select: { id: true, number: true, status: true } },
  lines: { orderBy: { position: 'asc' as const } },
  payments: { where: { status: 'COMPLETED' }, select: { id: true, reference: true, amount: true, currency: true, method: true, paidAt: true } },
} satisfies Prisma.InvoiceInclude

function normalizeLines(lines: LinePayload[]) {
  return lines.map((l, i) => ({
    description: l.description.trim(),
    quantity: round2(l.quantity),
    unitPrice: round2(l.unitPrice),
    total: round2(round2(l.quantity) * round2(l.unitPrice)),
    position: i,
  }))
}

/** Immuabilité serveur (§7.2) — exporté pour les routes. */
export { assertInvoiceMutable }

/** Recalcul amountPaid = somme des paiements COMPLETED (interdit 33). */
async function recomputeAmountPaid(tx: Tx, invoiceId: string): Promise<number> {
  const agg = await tx.payment.aggregate({
    _sum: { amount: true },
    where: { invoiceId, status: 'COMPLETED' },
  })
  const amountPaid = round2(agg._sum.amount ?? 0)
  await tx.invoice.update({ where: { id: invoiceId }, data: { amountPaid } })
  return amountPaid
}

/** Création DRAFT — AUCUN numéro légal (D-P3-1), draftRef interne. */
export async function createInvoice(input: CreateInvoiceInput) {
  const currency = input.currency ?? 'USD'
  validateCurrency(currency, input.exchangeRate)
  const norm = normalizeLines(input.lines)
  if (norm.length === 0) throw new HttpError(400, 'LINES_REQUIRED', 'Au moins une ligne est requise')
  if (norm.some((l) => !l.description || l.quantity <= 0 || l.unitPrice < 0)) {
    throw new HttpError(400, 'LINE_INVALID', 'Chaque ligne requiert une description, une quantité > 0 et un prix unitaire ≥ 0')
  }
  const totals = computeTotals(norm, input.discount ?? 0, (input.discountType ?? null) as "PERCENT" | "FIXED" | null, input.taxRate ?? 0)
  if (totals.total <= 0) throw new HttpError(400, 'TOTAL_INVALID', 'Le montant total doit être > 0')
  const client = await db.client.findUnique({ where: { id: input.clientId }, select: { id: true, archivedAt: true } })
  if (!client || client.archivedAt) throw new HttpError(404, 'CLIENT_NOT_FOUND', 'Client introuvable ou archivé')
  if (input.orderId) {
    const order = await db.order.findUnique({ where: { id: input.orderId }, select: { id: true, status: true, clientId: true, number: true } })
    if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Commande introuvable')
    if (order.status === 'CANCELLED') throw new HttpError(403, 'ORDER_CANCELLED', 'Impossible de facturer une commande annulée (interdit 44)')
    if (order.clientId !== input.clientId) throw new HttpError(400, 'CLIENT_MISMATCH', 'La commande appartient à un autre client')
  }

  return db.$transaction(async (tx) => {
    const draftRef = `DRAFT-${randomUUID()}`
    const invoice = await tx.invoice.create({
      data: {
        draftRef,
        clientId: input.clientId,
        orderId: input.orderId ?? null,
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
        dueAt: input.dueAt ?? null,
        createdBy: input.createdBy,
        lines: { create: norm },
      },
      include: INVOICE_INCLUDE,
    })
    await tx.auditLog.create({
      data: {
        actorId: input.createdBy, action: 'INVOICE_CREATED', entity: 'Invoice', entityId: invoice.id,
        meta: JSON.stringify({ draftRef, total: totals.total, currency, orderId: input.orderId ?? null, lines: norm.length }),
      },
    })
    return invoice
  })
}

/** Modification — DRAFT uniquement (assertInvoiceMutable, interdits 25/37). */
export async function updateInvoice(id: string, actorId: string, actorRole: string, patch: Partial<CreateInvoiceInput>) {
  return db.$transaction(async (tx) => {
    const inv = await tx.invoice.findUnique({ where: { id }, include: { lines: true } })
    if (!inv) throw new HttpError(404, 'NOT_FOUND', 'Facture introuvable')
    assertInvoiceMutable(inv)
    const currency = patch.currency ?? inv.currency
    validateCurrency(currency, patch.exchangeRate ?? inv.exchangeRate)
    const lines = patch.lines ? normalizeLines(patch.lines) : inv.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total, position: l.position }))
    if (lines.length === 0) throw new HttpError(400, 'LINES_REQUIRED', 'Au moins une ligne est requise')
    const totals = computeTotals(lines, patch.discount ?? inv.discount, ((patch.discountType ?? inv.discountType) as 'PERCENT' | 'FIXED' | null), patch.taxRate ?? inv.taxRate)
    if (totals.total <= 0) throw new HttpError(400, 'TOTAL_INVALID', 'Le montant total doit être > 0')
    if (patch.clientId && patch.clientId !== inv.clientId) throw new HttpError(403, 'CLIENT_CHANGE_FORBIDDEN', 'Le client d\u2019une facture ne peut pas être modifié — annulez (VOID) et recréez')
    await tx.invoiceLine.deleteMany({ where: { invoiceId: id } })
    const updated = await tx.invoice.update({
      where: { id },
      data: {
        currency,
        exchangeRate: currency === 'CDF' ? (patch.exchangeRate ?? inv.exchangeRate) : (patch.exchangeRate ?? null),
        subtotal: totals.subtotal,
        discount: patch.discount ?? inv.discount,
        discountType: patch.discountType ?? inv.discountType,
        taxRate: patch.taxRate ?? inv.taxRate,
        taxAmount: totals.taxAmount,
        total: totals.total,
        notesInternal: patch.notesInternal ?? inv.notesInternal,
        notesPublic: patch.notesPublic ?? inv.notesPublic,
        dueAt: patch.dueAt ?? inv.dueAt,
        lines: { create: lines },
      },
      include: INVOICE_INCLUDE,
    })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'INVOICE_UPDATED', entity: 'Invoice', entityId: id, meta: JSON.stringify({ draftRef: inv.draftRef, total: totals.total }) },
    })
    return updated
  })
}

/**
 * ÉMISSION ISSUED (§7.1-7.2 — CRITIQUE) :
 * 1. re-vérification DRAFT dans la tx
 * 2. numéro FAC-YYYY-NNNN (nextSequenceInTx — SQLite sérialise, zéro trou)
 * 3. PDF FIGÉ (échec ⇒ throw ⇒ rollback ⇒ aucun numéro consommé)
 * 4. update + audit INVOICE_ISSUED (pdfHash) + notification client
 */
export async function issueInvoice(id: string, actorId: string, actorRole: string) {
  // Phase 7.5 : pré-chauffe le cache société HORS transaction (sinon la lecture
  // imbriquée du rendu PDF se bloque sur le verrou d'écriture SQLite de la tx).
  await prewarmCompanyCache()
  // Phase 8A : contexte template (layout + signature scellée) résolu HORS transaction
  // — fallback strict si aucun template ACTIVE (ctx null ⇒ rendu historique inchangé).
  await prewarmDocumentContext('INVOICE')
  const docCtx: DocumentContext | null = await resolveDocumentContext('INVOICE')
  return db.$transaction(
    async (tx) => {
    const inv = await tx.invoice.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, country: true, nif: true, rccm: true } },
        lines: { orderBy: { position: 'asc' } },
      },
    })
    if (!inv) throw new HttpError(404, 'NOT_FOUND', 'Facture introuvable')
    if (inv.status !== 'DRAFT') throw new HttpError(400, 'INVALID_TRANSITION', `Émission impossible depuis ${inv.status}`)
    if (inv.number) throw new HttpError(500, 'DRAFT_HAS_NUMBER', 'Incohérence : une facture DRAFT ne doit pas avoir de numéro légal')

    const year = new Date().getFullYear()
    const now = new Date()
    // Numéro + rendu + écriture figée avec retry de collision : si un tx précédent
    // a échoué APRÈS l'écriture du fichier (rollback — le fichier n'est pas annulable),
    // le numéro est « empoisonné » → on avance à la séquence suivante (max 5 essais)
    // au lieu d'échouer définitivement (Phase 7.5).
    let number = ''
    let seq = 0
    let frozen: { sha256: string; relPath: string } | null = null
    let lastFrozenErr: unknown = null
    for (let attemptIdx = 0; attemptIdx < 5; attemptIdx++) {
      const s = await nextSequenceInTx(tx, 'FAC', year)
      seq = s.seq
      number = formatNumber('FAC', year, seq)
      let pdf: Uint8Array
      try {
        pdf = await issuePdfRenderer({
          number,
          status: 'ISSUED',
          currency: inv.currency,
          exchangeRate: inv.exchangeRate,
          lines: inv.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total })),
          subtotal: inv.subtotal,
          discountAmount: inv.discount > 0 ? round2(inv.discountType === 'PERCENT' ? (inv.subtotal * inv.discount) / 100 : inv.discount) : 0,
          taxAmount: inv.taxAmount,
          total: inv.total,
          notesPublic: inv.notesPublic,
          expiresAt: null,
          issuedOn: now,
          issuedAt: now,
          dueAt: inv.dueAt,
          client: inv.client,
        }, docCtx)
      } catch (err) {
        // Échec PDF → rollback total → aucun numéro consommé (§7.1 règle 3)
        console.error('[invoice-issue] échec génération PDF — rollback', err)
        throw new HttpError(500, 'PDF_GENERATION_FAILED', 'Échec de génération du PDF — émission annulée, aucun numéro consommé')
      }
      // pdfPath stocké AVEC le préfixe `invoices/` ; le fichier est écrit sous invoicesRoot()
      const pdfRel = `${year}/${String(seq).padStart(4, '0')}.pdf`
      try {
        frozen = writeFrozenPdf(invoicesRoot(), pdfRel, pdf)
        break
      } catch (e) {
        if (e instanceof HttpError && e.code === 'PDF_ALREADY_FROZEN' && attemptIdx < 4) {
          lastFrozenErr = e
          continue // numéro empoisonné (fichier orphelin) → séquence suivante
        }
        throw e
      }
    }
    if (!frozen) {
      console.error('[invoice-issue] 5 collisions PDF_ALREADY_FROZEN consécutives', lastFrozenErr)
      throw new HttpError(500, 'PDF_SEQUENCE_EXHAUSTED', 'Impossible d\u2019allouer un numéro de PDF libre après 5 essais')
    }
    const pdfPathStored = `invoices/${frozen.relPath}`

    const updated = await tx.invoice.update({
      where: { id },
      data: { number, status: 'ISSUED', issuedAt: now, pdfPath: pdfPathStored, pdfHash: frozen.sha256 },
      include: INVOICE_INCLUDE,
    })
    await tx.auditLog.create({
      data: {
        actorId, actorRole, action: 'INVOICE_ISSUED', entity: 'Invoice', entityId: id,
        meta: JSON.stringify({ reference: number, pdfHash: frozen.sha256, pdfPath: frozen.relPath, total: inv.total, currency: inv.currency, draftRef: inv.draftRef }),
      },
    })
    if (inv.client.email) {
      await tx.notification.create({
        data: {
          clientId: inv.clientId, type: 'INVOICE_ISSUED', channel: 'IN_APP', deliveryStatus: 'SENT',
          title: `Facture ${number}`, body: `Facture de ${inv.total} ${inv.currency} émise — à payer avant le ${inv.dueAt ? inv.dueAt.toISOString().slice(0, 10) : 'sans échéance'}`,
          meta: JSON.stringify({ invoiceId: id }),
        },
      })
      await tx.notification.create({
        data: {
          clientId: inv.clientId, type: 'INVOICE_ISSUED', channel: 'EMAIL', deliveryStatus: 'PENDING',
          title: `Facture ${number}`, body: `Facture de ${inv.total} ${inv.currency} émise — à payer avant le ${inv.dueAt ? inv.dueAt.toISOString().slice(0, 10) : 'sans échéance'}`,
          meta: JSON.stringify({ invoiceId: id, to: inv.client.email }),
        },
      })
    }
    return updated
    },
    { timeout: 60000, maxWait: 20000 }, // PDF généré DANS la transaction (§7.1) — premier rendu froid ~20 s en dev
  )
}

/**
 * Annulation VOID (§7.3) — raison obligatoire (10-500), numéro CONSERVÉ (jamais réutilisé),
 * PDF original conservé + PDF VOID séparé (D-P3-4). Paiements liés → refus 409 (D-P3-2).
 */
export async function voidInvoice(id: string, reason: string, actorId: string, actorRole: string) {
  const clean = reason.trim()
  if (clean.length < 10 || clean.length > 500) {
    throw new HttpError(400, 'REASON_REQUIRED', 'Motif d\u2019annulation obligatoire (10-500 caractères)')
  }
  await prewarmCompanyCache() // cache société avant tx (rendu PDF imbriqué)
  await prewarmDocumentContext('INVOICE')
  const docCtx: DocumentContext | null = await resolveDocumentContext('INVOICE')
  return db.$transaction(
    async (tx) => {
    const inv = await tx.invoice.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, country: true, nif: true, rccm: true } },
        lines: { orderBy: { position: 'asc' } },
        payments: { where: { status: 'COMPLETED' }, select: { id: true, reference: true } },
      },
    })
    if (!inv) throw new HttpError(404, 'NOT_FOUND', 'Facture introuvable')
    assertInvoiceTransition(inv.status, 'VOID')
    // D-P3-2 : intégrité financière — annuler les paiements d'abord (ADMIN)
    if (inv.payments.length > 0) {
      throw new HttpError(409, 'PAYMENTS_ATTACHED', `Cette facture a ${inv.payments.length} paiement(s) lié(s) — annulez d'abord les paiements (ADMIN)`, { payments: inv.payments.map((p) => p.reference) })
    }
    const now = new Date()
    let voidPdfPath: string | null = null
    if (inv.status === 'ISSUED' && inv.number) {
      try {
        const year = inv.issuedAt ? inv.issuedAt.getFullYear() : new Date().getFullYear()
        const voidPdf = await voidPdfRenderer({
          number: inv.number, status: 'VOID', currency: inv.currency, exchangeRate: inv.exchangeRate,
          lines: inv.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total })),
          subtotal: inv.subtotal,
          discountAmount: inv.discount > 0 ? round2(inv.discountType === 'PERCENT' ? (inv.subtotal * inv.discount) / 100 : inv.discount) : 0,
          taxAmount: inv.taxAmount, total: inv.total,
          notesPublic: inv.notesPublic, expiresAt: null, issuedOn: inv.issuedAt ?? now,
          issuedAt: inv.issuedAt ?? now, dueAt: inv.dueAt, amountPaid: inv.amountPaid, client: inv.client,
          voidReason: clean, voidedAt: now,
        }, docCtx)
        const voidRel = `${year}/${(inv.number.split('-')[2] ?? '0000')}-VOID.pdf`
        writeFrozenPdf(invoicesRoot(), voidRel, voidPdf)
        voidPdfPath = `invoices/${voidRel}`
      } catch (err) {
        console.error('[invoice-void] échec PDF VOID — rollback', err)
        throw new HttpError(500, 'PDF_GENERATION_FAILED', 'Échec de génération du PDF VOID — annulation abandonnée')
      }
    }
    const updated = await tx.invoice.update({
      where: { id },
      data: { status: 'VOID', voidedAt: now, voidedBy: actorId, voidReason: clean, ...(voidPdfPath ? { voidPdfPath } : {}) },
      include: INVOICE_INCLUDE,
    })
    await tx.auditLog.create({
      data: { actorId, actorRole, action: 'INVOICE_VOIDED', entity: 'Invoice', entityId: id, meta: JSON.stringify({ number: inv.number, draftRef: inv.draftRef, reason: clean, voidPdfPath }) },
    })
    return updated
    },
    { timeout: 20000, maxWait: 10000 },
  )
}

/** Émission en masse (max 50) — chaque émission est atomique et indépendante. */
export async function issueInvoicesBulk(ids: string[], actorId: string, actorRole: string) {
  if (ids.length === 0 || ids.length > 50) throw new HttpError(400, 'BULK_LIMIT', 'Sélectionnez entre 1 et 50 factures')
  const results: { id: string; ok: boolean; reference?: string; error?: string }[] = []
  for (const id of ids) {
    try {
      const inv = await issueInvoice(id, actorId, actorRole)
      results.push({ id, ok: true, reference: inv.number ?? undefined })
    } catch (e) {
      results.push({ id, ok: false, error: e instanceof HttpError ? e.code : 'INTERNAL' })
    }
  }
  return results
}

/** Annulation en masse (max 50, raison commune). */
export async function voidInvoicesBulk(ids: string[], reason: string, actorId: string, actorRole: string) {
  if (ids.length === 0 || ids.length > 50) throw new HttpError(400, 'BULK_LIMIT', 'Sélectionnez entre 1 et 50 factures')
  const results: { id: string; ok: boolean; error?: string }[] = []
  for (const id of ids) {
    try {
      await voidInvoice(id, reason, actorId, actorRole)
      results.push({ id, ok: true })
    } catch (e) {
      results.push({ id, ok: false, error: e instanceof HttpError ? e.code : 'INTERNAL' })
    }
  }
  return results
}

/** Notification overdue (cron 08:00) — ISSUED + dueAt < now + amountPaid < total. */
export async function notifyOverdueInvoices(now = new Date()): Promise<string[]> {
  const issued = await db.invoice.findMany({
    where: { status: 'ISSUED', dueAt: { lt: now } },
    select: { id: true, number: true, clientId: true, total: true, currency: true, dueAt: true, amountPaid: true },
  })
  const allOverdue = issued.filter((p) => p.amountPaid < p.total)
  const refs: string[] = []
  for (const inv of allOverdue) {
    refs.push(inv.number ?? inv.id)
    const days = inv.dueAt ? Math.floor((now.getTime() - inv.dueAt.getTime()) / 86400000) : 0
    await notifyStaff({
      type: 'INVOICE_OVERDUE',
      title: `Facture ${inv.number ?? ''} en retard (${days}j)`,
      body: `Facture ${inv.number} (${inv.total} ${inv.currency}) — payé ${round2(inv.amountPaid)} — en retard de ${days} jour(s). Relancer le client ?`,
      meta: { invoiceId: inv.id },
    })
    await notify({
      clientId: inv.clientId, type: 'INVOICE_OVERDUE',
      title: `Rappel : facture ${inv.number} en retard`,
      body: `Votre facture ${inv.number} (${inv.total} ${inv.currency}) est en retard de paiement depuis ${days} jour(s).`,
      meta: { invoiceId: inv.id },
    })
  }
  return refs
}
