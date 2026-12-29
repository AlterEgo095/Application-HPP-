'use client'

/**
 * OrderRow (Phase 3) — ligne de liste commande : référence mono + client +
 * montant + pill statut + date + lien devis source (quote.number cliquable).
 */
import type { KeyboardEvent } from 'react'
import { fmtDate } from '@/lib/hpp-client'
import { formatAmount } from '@/lib/hpp-money'
import { OrderStatusPill } from './order-status-pill'

export interface OrderRowData {
  id: string
  number: string
  clientName: string
  total: number
  currency: string
  status: string
  createdAt: string
  quote?: { id: string; number: string } | null
}

export function OrderRow({
  order,
  onOpen,
  onOpenQuote,
}: {
  order: OrderRowData
  onOpen: (order: OrderRowData) => void
  onOpenQuote?: (quoteId: string) => void
}) {
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onOpen(order)
    }
  }

  return (
    <div
      data-hpp-order-row
      data-hpp-order-ref={order.number}
      data-hpp-order-status={order.status}
      role="button"
      tabIndex={0}
      onClick={() => onOpen(order)}
      onKeyDown={onKeyDown}
      className="rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-xs font-bold text-[#0B5FFF]">{order.number}</span>
        <OrderStatusPill status={order.status} />
      </div>
      <p className="mt-1 truncate font-semibold text-slate-900">{order.clientName}</p>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-slate-900">{formatAmount(order.total, order.currency)}</span>
        <span className="shrink-0 text-[10px] text-slate-500">{fmtDate(order.createdAt)}</span>
      </div>
      {order.quote && (
        <div className="mt-1.5 border-t border-slate-100 pt-1.5">
          {onOpenQuote ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenQuote(order.quote!.id)
              }}
              data-hpp-order-quote-link
              className="flex items-center gap-1 text-xs font-semibold text-[#0B5FFF] underline underline-offset-2"
            >
              Devis source : <span className="font-mono">{order.quote.number}</span>
            </button>
          ) : (
            <span className="text-xs text-slate-500">
              Devis source : <span className="font-mono font-semibold">{order.quote.number}</span>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
