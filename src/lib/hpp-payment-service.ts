/**
 * Service paiements (Phase 3 §3.11 + §7.4-7.5) — CRITIQUE FINANCIER.
 * - Création atomique : numéro PAY + paiement + recalc Invoice.amountPaid (somme COMPLETED) + audit.
 * - D-P3-3 : devise du paiement = devise de la facture (sinon 403 CURRENCY_MISMATCH).
 * - Refus : paiement > solde (403), facture VOID (403), facture DRAFT (400).
 * - Annulation : ADMIN only (RBAC route) + raison ≥ 10 chars + décrément amountPaid.
 */
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { round2, isSupportedCurrency } from '@/lib/hpp-currency'
import { nextSequenceInTx, formatNumber } from '@/lib/hpp-sequence'
import { notifySafe, notifyStaffSafe } from '@/lib/hpp-notify'
import type { Prisma } from '@prisma/client'

type Tx = Prisma.TransactionClient

export const PAYMENT_METHODS = ['M_PESA', 'ORANGE', 'AIRTEL', 'VIREMENT', 'CASH', 'AUTRE'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export interface CreatePaymentInput {
  clientId: string
  invoiceId?: string | null
  orderId?: string | null
  amount: number
  currency?: string
  method: PaymentMethod
  externalRef?: string | null
  proofPath?: string | null
  paidAt?: Date
  notes?: string | null
  createdBy: string
}

const PAYMENT_INCLUDE = {
  client: { select: { id: true, name: true, email: true } },
  invoice: { select: { id: true, number: true, status: true, currency: true } },
  order: { select: { id: true, number: true } },
} satisfies Prisma.PaymentInclude

async function recomputeAmountPaid(tx: Tx, invoiceId: string): Promise<number> {
  const agg = await tx.payment.aggregate({ _sum: { amount: true }, where: { invoiceId, status: 'COMPLETED' } })
  const amountPaid = round2(agg._sum.amount ?? 0)
  await tx.invoice.update({ where: { id: invoiceId }, data: { amountPaid } })
  return amountPaid
}

/** Création — transaction atomique (§7.4 règle 2). */
export async function createPayment(input: CreatePaymentInput) {
  const amount = round2(input.amount)
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'AMOUNT_INVALID', 'Le montant doit être > 0')
  if (!PAYMENT_METHODS.includes(input.method)) throw new HttpError(400, 'METHOD_INVALID', `Méthode invalide (${PAYMENT_METHODS.join(', ')})`)
  if (input.method !== 'CASH' && !input.externalRef?.trim()) {
    throw new HttpError(400, 'EXTERNAL_REF_REQUIRED', 'La référence externe (transaction mobile money / virement) est obligatoire sauf en espèces')
  }
  const paidAt = input.paidAt ?? new Date()
  const now = new Date()
  if (paidAt.getTime() > now.getTime() + 60000) throw new HttpError(400, 'PAID_AT_FUTURE', 'La date de paiement ne peut pas être dans le futur')
  const currency = input.currency ?? 'USD'
  if (!isSupportedCurrency(currency)) throw new HttpError(400, 'CURRENCY_INVALID', `Devise non supportée : ${currency} (USD ou CDF)`)

  return db.$transaction(
    async (tx) => {
    const client = await tx.client.findUnique({ where: { id: input.clientId }, select: { id: true, archivedAt: true } })
    if (!client || client.archivedAt) throw new HttpError(404, 'CLIENT_NOT_FOUND', 'Client introuvable ou archivé')

    if (input.invoiceId) {
      const inv = await tx.invoice.findUnique({ where: { id: input.invoiceId }, select: { id: true, status: true, currency: true, total: true, amountPaid: true, clientId: true, number: true } })
      if (!inv) throw new HttpError(404, 'INVOICE_NOT_FOUND', 'Facture introuvable')
      if (inv.status === 'VOID') throw new HttpError(403, 'INVOICE_VOIDED', 'Impossible de payer une facture annulée (interdit 30)')
      if (inv.status === 'DRAFT') throw new HttpError(400, 'INVOICE_NOT_ISSUED', 'La facture doit être émise (ISSUED) pour recevoir un paiement')
      if (inv.clientId !== input.clientId) throw new HttpError(400, 'CLIENT_MISMATCH', 'La facture appartient à un autre client')
      if (inv.currency !== currency) {
        throw new HttpError(403, 'CURRENCY_MISMATCH', `Le paiement doit être dans la devise de la facture : ${inv.currency} (D-P3-3 : pas de conversion)`)
      }
      const balance = round2(inv.total - inv.amountPaid)
      if (balance <= 0) throw new HttpError(403, 'BALANCE_SETTLED', 'Le solde de cette facture est déjà réglé')
      if (amount > balance) {
        throw new HttpError(403, 'AMOUNT_EXCEEDS_BALANCE', `Montant supérieur au solde dû : ${balance} ${inv.currency}`)
      }
    }

    const { seq, year } = await nextSequenceInTx(tx, 'PAY')
    const reference = formatNumber('PAY', year, seq)
    const payment = await tx.payment.create({
      data: {
        reference,
        clientId: input.clientId,
        invoiceId: input.invoiceId ?? null,
        orderId: input.orderId ?? null,
        amount,
        currency,
        method: input.method,
        externalRef: input.externalRef?.trim() || null,
        proofPath: input.proofPath ?? null,
        paidAt,
        status: 'COMPLETED',
        notes: input.notes ?? null,
        createdBy: input.createdBy,
      },
      include: PAYMENT_INCLUDE,
    })

    let invoiceUpdated: { number: string | null; amountPaid: number; total: number } | null = null
    if (input.invoiceId) {
      const amountPaid = await recomputeAmountPaid(tx, input.invoiceId)
      const inv = await tx.invoice.findUnique({ where: { id: input.invoiceId }, select: { number: true, total: true, clientId: true } })
      invoiceUpdated = { number: inv?.number ?? null, amountPaid, total: inv?.total ?? 0 }
    }

    await tx.auditLog.create({
      data: {
        actorId: input.createdBy, action: 'PAYMENT_RECORDED', entity: 'Payment', entityId: payment.id,
        meta: JSON.stringify({ reference, amount, currency, method: input.method, externalRef: input.externalRef ?? null, invoiceId: input.invoiceId ?? null, orderId: input.orderId ?? null, proofPath: input.proofPath ?? null, newAmountPaid: invoiceUpdated?.amountPaid }),
      },
    })

    return { payment, invoiceUpdated }
    },
    { timeout: 20000, maxWait: 10000 },
  ).then(({ payment, invoiceUpdated }) => {
    // Notifications HORS transaction (helpers utilisent la connexion globale — deadlock sinon)
    if (invoiceUpdated?.number) {
      void notifySafe({
        clientId: input.clientId, type: 'PAYMENT_RECORDED',
        title: `Paiement reçu — ${amount} ${currency}`,
        body: `Paiement de ${amount} ${currency} enregistré sur la facture ${invoiceUpdated.number}.`,
        meta: { paymentId: payment.id, invoiceId: input.invoiceId },
      })
      void notifyStaffSafe({
        type: 'INVOICE_PAID',
        title: invoiceUpdated.amountPaid >= invoiceUpdated.total ? `Facture ${invoiceUpdated.number} payée` : `Paiement partiel sur ${invoiceUpdated.number}`,
        body: invoiceUpdated.amountPaid >= invoiceUpdated.total
          ? `Facture ${invoiceUpdated.number} intégralement payée (${invoiceUpdated.amountPaid}/${invoiceUpdated.total} ${currency}).`
          : `Facture ${invoiceUpdated.number} : ${invoiceUpdated.amountPaid}/${invoiceUpdated.total} ${currency} payés.`,
        meta: { paymentId: payment.id, invoiceId: input.invoiceId },
      })
    }
    return payment
  })
}

/** Annulation — ADMIN only (vérifié dans la route), raison ≥ 10 chars, décrément atomique. */
export async function cancelPayment(id: string, reason: string, actorId: string, actorRole: string) {
  const clean = reason.trim()
  if (clean.length < 10 || clean.length > 500) throw new HttpError(400, 'REASON_REQUIRED', 'Motif d\u2019annulation obligatoire (10-500 caractères)')
  return db.$transaction(
    async (tx) => {
      const p = await tx.payment.findUnique({ where: { id }, include: PAYMENT_INCLUDE })
      if (!p) throw new HttpError(404, 'NOT_FOUND', 'Paiement introuvable')
      if (p.status !== 'COMPLETED') throw new HttpError(400, 'INVALID_TRANSITION', `Paiement déjà annulé`)
      await tx.payment.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: actorId, cancelReason: clean },
      })
      let newAmountPaid: number | null = null
      if (p.invoiceId) newAmountPaid = await recomputeAmountPaid(tx, p.invoiceId)
      await tx.auditLog.create({
        data: {
          actorId, actorRole, action: 'PAYMENT_CANCELLED', entity: 'Payment', entityId: id,
          meta: JSON.stringify({ reference: p.reference, amount: p.amount, currency: p.currency, reason: clean, newAmountPaid }),
        },
      })
      return { reference: p.reference, amount: p.amount, currency: p.currency, newAmountPaid }
    },
    { timeout: 20000, maxWait: 10000 },
  ).then((info) => {
    void notifyStaffSafe({
      type: 'PAYMENT_CANCELLED',
      title: `Paiement ${info.reference} annulé`,
      body: `Paiement de ${info.amount} ${info.currency} (${info.reference}) annulé — raison : ${clean}`,
      meta: { paymentId: id },
    })
    return { ...info, status: 'CANCELLED', cancelReason: clean }
  })
}
