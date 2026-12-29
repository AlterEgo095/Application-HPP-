'use client'

/**
 * InvoiceStatusPill (Phase 3) — statut facture (DRAFT slate / ISSUED blue /
 * VOID red) + badge paiement optionnel :
 * - « Payée » verte si amountPaid >= total
 * - « Partiel » ambre si 0 < amountPaid < total
 * - « Impayée » rouge si ISSUED + dueAt passée + amountPaid = 0
 */
import { Badge } from '@/components/ui/badge'

export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'VOID'

const INVOICE_STATUS_STYLES: Record<InvoiceStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  ISSUED: 'bg-blue-50 text-[#003087] border-blue-200',
  VOID: 'bg-red-100 text-red-800 border-red-200',
}

const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  DRAFT: 'Brouillon',
  ISSUED: 'Émise',
  VOID: 'Annulée',
}

export type PaymentState = 'paid' | 'partial' | 'unpaid'

const PAYMENT_STATE_STYLES: Record<PaymentState, string> = {
  paid: 'bg-[#30A46C]/15 text-green-800 border-[#30A46C]/30',
  partial: 'bg-amber-100 text-amber-800 border-amber-200',
  unpaid: 'bg-red-100 text-red-800 border-red-200',
}

const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  paid: 'Payée',
  partial: 'Partiel',
  unpaid: 'Impayée',
}

export function invoiceStatusLabel(status: string): string {
  return INVOICE_STATUS_LABELS[status as InvoiceStatus] ?? status
}

/** Détermine l'état de paiement affichable (null = pas de badge). */
export function paymentState(
  status: string,
  amountPaid?: number | null,
  total?: number | null,
  dueAt?: string | Date | null,
): PaymentState | null {
  if (typeof amountPaid !== 'number' || typeof total !== 'number' || total <= 0) return null
  if (amountPaid >= total) return 'paid'
  if (amountPaid > 0) return 'partial'
  if (status === 'ISSUED' && dueAt) {
    const due = new Date(dueAt).getTime()
    if (Number.isFinite(due) && due < Date.now()) return 'unpaid'
  }
  return null
}

/** Badge paiement seul (data-hpp-payment-badge — utilisé par InvoiceRow). */
export function PaymentBadge({
  status,
  amountPaid,
  total,
  dueAt,
  className = '',
}: {
  status: string
  amountPaid?: number | null
  total?: number | null
  dueAt?: string | Date | null
  className?: string
}) {
  const state = paymentState(status, amountPaid, total, dueAt)
  if (!state) return null
  return (
    <Badge variant="outline" data-hpp-payment-badge className={`${PAYMENT_STATE_STYLES[state]} font-medium ${className}`}>
      {PAYMENT_STATE_LABELS[state]}
    </Badge>
  )
}

export function InvoiceStatusPill({
  status,
  amountPaid,
  total,
  dueAt,
  className = '',
}: {
  status: string
  amountPaid?: number | null
  total?: number | null
  dueAt?: string | Date | null
  className?: string
}) {
  const style = INVOICE_STATUS_STYLES[status as InvoiceStatus] ?? 'bg-slate-100 text-slate-700 border-slate-200'
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <Badge variant="outline" className={`${style} font-medium`}>
        {invoiceStatusLabel(status)}
      </Badge>
      <PaymentBadge status={status} amountPaid={amountPaid} total={total} dueAt={dueAt} />
    </span>
  )
}
