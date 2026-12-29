'use client'

/**
 * PaymentRow (Phase 3) — ligne de liste paiement : référence + client +
 * montant + badge méthode + date + facture liée.
 */
import type { KeyboardEvent } from 'react'
import { fmtDate } from '@/lib/hpp-client'
import { formatAmount } from '@/lib/hpp-money'
import { PaymentMethodBadge } from './payment-method-badge'

export interface PaymentRowData {
  id: string
  reference: string
  clientName: string
  amount: number
  currency: string
  method: string
  paidAt: string
  invoice?: { id: string; number: string } | null
}

export function PaymentRow({
  payment,
  onOpen,
  onOpenInvoice,
}: {
  payment: PaymentRowData
  onOpen?: (payment: PaymentRowData) => void
  onOpenInvoice?: (invoiceId: string) => void
}) {
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!onOpen) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onOpen(payment)
    }
  }

  return (
    <div
      data-hpp-payment-row
      data-hpp-payment-ref={payment.reference}
      data-hpp-payment-amount={payment.amount}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen ? () => onOpen(payment) : undefined}
      onKeyDown={onKeyDown}
      className="rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-xs font-bold text-[#0B5FFF]">{payment.reference}</span>
        <PaymentMethodBadge method={payment.method} />
      </div>
      <p className="mt-1 truncate font-semibold text-slate-900">{payment.clientName}</p>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <span data-hpp-payment-amount-text className="text-sm font-bold text-green-700">
          + {formatAmount(payment.amount, payment.currency)}
        </span>
        <span className="shrink-0 text-[10px] text-slate-500">{fmtDate(payment.paidAt)}</span>
      </div>
      {payment.invoice && (
        <div className="mt-1.5 border-t border-slate-100 pt-1.5">
          {onOpenInvoice ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenInvoice(payment.invoice!.id)
              }}
              data-hpp-payment-invoice-link
              className="flex items-center gap-1 text-xs font-semibold text-[#0B5FFF] underline underline-offset-2"
            >
              Facture : <span className="font-mono">{payment.invoice.number}</span>
            </button>
          ) : (
            <span className="text-xs text-slate-500">
              Facture : <span className="font-mono font-semibold">{payment.invoice.number}</span>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
