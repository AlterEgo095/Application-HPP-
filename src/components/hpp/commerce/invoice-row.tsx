'use client'

/**
 * InvoiceRow (Phase 3) — ligne de liste facture : référence mono + client +
 * montant + pill statut + badge paiement (data-hpp-payment-badge) + échéance
 * + lien commande source.
 */
import type { KeyboardEvent } from 'react'
import { fmtDate } from '@/lib/hpp-client'
import { formatAmount } from '@/lib/hpp-money'
import { InvoiceStatusPill } from './invoice-status-pill'

export interface InvoiceRowData {
  id: string
  number: string
  clientName: string
  total: number
  amountPaid?: number | null
  currency: string
  status: string
  createdAt?: string | null
  dueAt?: string | null
  order?: { id: string; number: string } | null
}

export function InvoiceRow({
  invoice,
  onOpen,
  onOpenOrder,
}: {
  invoice: InvoiceRowData
  onOpen: (invoice: InvoiceRowData) => void
  onOpenOrder?: (orderId: string) => void
}) {
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onOpen(invoice)
    }
  }

  const dueOverdue = invoice.status === 'ISSUED' && !!invoice.dueAt && new Date(invoice.dueAt).getTime() < Date.now()

  return (
    <div
      data-hpp-invoice-row
      data-hpp-invoice-ref={invoice.number}
      data-hpp-invoice-status={invoice.status}
      role="button"
      tabIndex={0}
      onClick={() => onOpen(invoice)}
      onKeyDown={onKeyDown}
      className="rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-xs font-bold text-[#0B5FFF]">{invoice.number}</span>
        <InvoiceStatusPill status={invoice.status} amountPaid={invoice.amountPaid} total={invoice.total} dueAt={invoice.dueAt} />
      </div>
      <p className="mt-1 truncate font-semibold text-slate-900">{invoice.clientName}</p>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-slate-900">{formatAmount(invoice.total, invoice.currency)}</span>
        <span className="shrink-0 text-[10px] text-slate-500">
          {invoice.dueAt ? (
            <span className={dueOverdue ? 'font-semibold text-red-700' : ''}>Échéance {fmtDate(invoice.dueAt)}</span>
          ) : invoice.createdAt ? (
            fmtDate(invoice.createdAt)
          ) : null}
        </span>
      </div>
      {invoice.order && (
        <div className="mt-1.5 border-t border-slate-100 pt-1.5">
          {onOpenOrder ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenOrder(invoice.order!.id)
              }}
              data-hpp-invoice-order-link
              className="flex items-center gap-1 text-xs font-semibold text-[#0B5FFF] underline underline-offset-2"
            >
              Commande : <span className="font-mono">{invoice.order.number}</span>
            </button>
          ) : (
            <span className="text-xs text-slate-500">
              Commande : <span className="font-mono font-semibold">{invoice.order.number}</span>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
