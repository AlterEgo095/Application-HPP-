'use client'

/**
 * QuoteAcceptDialog (Phase 3) — BottomSheet confirmation d'acceptation client :
 * « Accepter ce devis pour [montant] ? » + boutons Confirmer/Annuler.
 */
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { formatAmount } from '@/lib/hpp-money'

export function QuoteAcceptDialog({
  open,
  onOpenChange,
  quoteRef,
  total,
  currency,
  onConfirm,
  loading = false,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  quoteRef?: string
  total: number
  currency: string
  onConfirm: () => Promise<void> | void
  loading?: boolean
}) {
  const busy = loading === true
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Accepter le devis">
      <div className="space-y-4 pb-2">
        <p className="text-sm text-slate-700">
          Accepter ce devis{quoteRef ? <> <span className="font-mono font-bold text-[#0B5FFF]">{quoteRef}</span></> : null} pour{' '}
          <span data-hpp-quote-accept-amount className="font-bold text-slate-900">
            {formatAmount(total, currency)}
          </span>{' '}
          ?
        </p>
        <p className="text-xs text-slate-500">Le devis ne pourra plus être modifié après acceptation.</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="min-h-[44px] flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={busy}
            data-hpp-quote-accept-confirm
            className="min-h-[44px] flex-[2] rounded-xl bg-green-600 py-2.5 text-sm font-bold text-white active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? 'Confirmation…' : 'Confirmer'}
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
