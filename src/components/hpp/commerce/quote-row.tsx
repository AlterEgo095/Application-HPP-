'use client'

/**
 * QuoteRow (Phase 3) — ligne de liste devis : référence mono + client +
 * montant + pill statut + date + échéance. Badge rouge « En retard » si
 * SENT et expiresAt passée (data-hpp-quote-overdue) ; badge « Nouveau » si
 * sentAt < 24h. Swipe Envoyer/Annuler si handlers fournis (SwipeableRow).
 */
import type { KeyboardEvent } from 'react'
import { Send, XCircle } from 'lucide-react'
import { fmtDate } from '@/lib/hpp-client'
import { formatAmount } from '@/lib/hpp-money'
import { SwipeableRow } from '@/components/hpp/swipeable-row'
import { QuoteStatusPill } from './quote-status-pill'

export interface QuoteRowData {
  id: string
  number: string
  clientName: string
  total: number
  currency: string
  status: string
  createdAt: string
  expiresAt?: string | null
  sentAt?: string | null
  exchangeRate?: number | null
}

/** En retard = envoyé et échéance dépassée. */
export function isQuoteOverdue(q: Pick<QuoteRowData, 'status' | 'expiresAt'>): boolean {
  return q.status === 'SENT' && !!q.expiresAt && new Date(q.expiresAt).getTime() < Date.now()
}

/** Nouveau = envoyé il y a moins de 24h. */
export function isQuoteNew(q: Pick<QuoteRowData, 'sentAt'>): boolean {
  return !!q.sentAt && Date.now() - new Date(q.sentAt).getTime() < 86_400_000
}

export function QuoteRow({
  quote,
  onOpen,
  onSend,
  onCancel,
  selected,
  onSelect,
}: {
  quote: QuoteRowData
  onOpen: (quote: QuoteRowData) => void
  onSend?: (quote: QuoteRowData) => void
  onCancel?: (quote: QuoteRowData) => void
  selected?: boolean
  onSelect?: (quote: QuoteRowData) => void
}) {
  const overdue = isQuoteOverdue(quote)
  const isNew = isQuoteNew(quote)
  const selectMode = Boolean(onSelect)

  function activate() {
    if (selectMode) onSelect?.(quote)
    else onOpen(quote)
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      activate()
    }
  }

  const inner = (
    <div
      data-hpp-quote-row
      data-hpp-quote-ref={quote.number}
      data-hpp-quote-status={quote.status}
      data-hpp-quote-total={quote.total}
      role="button"
      tabIndex={0}
      onClick={activate}
      onKeyDown={onKeyDown}
      className={`p-3 text-left ${selectMode ? 'cursor-pointer' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {selectMode && (
            <input
              type="checkbox"
              aria-label={`Sélectionner le devis ${quote.number}`}
              checked={selected ?? false}
              onChange={() => onSelect?.(quote)}
              onClick={(e) => e.stopPropagation()}
              data-hpp-quote-select
              className="h-5 w-5 shrink-0 rounded border-slate-300 text-[#0B5FFF]"
            />
          )}
          <span className="truncate font-mono text-xs font-bold text-[#0B5FFF]">{quote.number}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {isNew && (
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-[#003087]" data-hpp-quote-new>
              Nouveau
            </span>
          )}
          {overdue && (
            <span
              data-hpp-quote-overdue
              className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700"
            >
              En retard
            </span>
          )}
          <QuoteStatusPill status={quote.status} />
        </div>
      </div>
      <p className="mt-1 truncate font-semibold text-slate-900">{quote.clientName}</p>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-slate-900">{formatAmount(quote.total, quote.currency)}</span>
        <span className="shrink-0 text-[10px] text-slate-500">
          Créé {fmtDate(quote.createdAt)}
          {quote.expiresAt ? (
            <span className={overdue ? 'font-semibold text-red-700' : ''}> · Échéance {fmtDate(quote.expiresAt)}</span>
          ) : null}
        </span>
      </div>
    </div>
  )

  return (
    <SwipeableRow
      disabled={!onSend && !onCancel}
      testId={`quote-${quote.id}`}
      leftAction={
        onCancel
          ? { label: 'Annuler', icon: <XCircle className="h-4 w-4" />, bg: 'bg-red-500 text-white', onAction: () => onCancel(quote) }
          : undefined
      }
      rightAction={
        onSend
          ? { label: 'Envoyer', icon: <Send className="h-4 w-4" />, bg: 'bg-[#0B5FFF] text-white', onAction: () => onSend(quote) }
          : undefined
      }
    >
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">{inner}</div>
    </SwipeableRow>
  )
}
