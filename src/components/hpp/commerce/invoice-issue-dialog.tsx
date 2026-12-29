'use client'

/**
 * InvoiceIssueDialog (Phase 3) — BottomSheet émission de facture :
 * avertissement irréversibilité (numéro FAC-* définitif + PDF figé) puis
 * bouton rouge « Émettre la facture » (data-hpp-invoice-issue-confirm).
 */
import { TriangleAlert } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { formatAmount } from '@/lib/hpp-money'
import { ActiveTemplateBanner } from '@/components/hpp/commerce/active-template-banner'

export function InvoiceIssueDialog({
  open,
  onOpenChange,
  invoiceRef,
  total,
  currency,
  onConfirm,
  loading = false,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  invoiceRef?: string
  total?: number
  currency?: string
  onConfirm: () => Promise<void> | void
  loading?: boolean
}) {
  const busy = loading === true
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Émettre la facture">
      <div className="space-y-4 pb-2">
        <div className="rounded-xl border border-red-200 bg-red-50 p-3">
          <p className="flex items-start gap-2 text-sm font-semibold text-red-800">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              Le numéro FAC-* sera attribué <span className="font-bold underline underline-offset-2">DÉFINITIVEMENT</span> et le
              PDF sera figé — action irréversible.
            </span>
          </p>
        </div>
        {invoiceRef && (
          <p className="text-sm text-slate-600">
            Facture <span className="font-mono font-bold text-[#0B5FFF]">{invoiceRef}</span>
            {typeof total === 'number' && currency ? <> d'un montant de <span className="font-bold text-slate-900">{formatAmount(total, currency)}</span></> : null}.
          </p>
        )}
        <p className="text-xs text-slate-500">Vérifiez les lignes, la TVA et les coordonnées client avant d'émettre.</p>
        <ActiveTemplateBanner docType="INVOICE" />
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
            data-hpp-invoice-issue-confirm
            className="min-h-[44px] flex-[2] rounded-xl bg-red-600 py-2.5 text-sm font-bold text-white active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? 'Émission…' : 'Émettre la facture'}
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
