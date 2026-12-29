'use client'

/**
 * TotalSummary (Phase 3) — récap des lignes d'un devis/commande/facture :
 * sous-total, remise (PERCENT ou FIXED), TVA, TOTAL gras + équivalent USD
 * si CDF (« ≈ $X au taux de Y »). Calcul/format via hpp-money (client-safe).
 */
import { formatAmount, formatRate, round2, toUsd } from '@/lib/hpp-money'

function SummaryRow({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between py-0.5">
      <span className={`text-sm ${muted ? 'text-slate-500' : 'text-slate-600'}`}>{label}</span>
      <span className={`text-sm ${muted ? 'text-slate-500' : 'font-medium text-slate-800'}`}>{value}</span>
    </div>
  )
}

export function TotalSummary({
  subtotal,
  discount = 0,
  discountType = 'FIXED',
  taxRate = 0,
  taxAmount = 0,
  total,
  currency,
  exchangeRate,
  className = '',
}: {
  subtotal: number
  discount?: number
  discountType?: 'PERCENT' | 'FIXED' | null
  taxRate?: number
  taxAmount?: number
  total: number
  currency: string
  exchangeRate?: number | null
  className?: string
}) {
  const discountAmount = discount > 0 ? round2(discountType === 'PERCENT' ? (subtotal * discount) / 100 : discount) : 0
  const hasRate = currency === 'CDF' && exchangeRate !== null && exchangeRate !== undefined && Number.isFinite(exchangeRate) && exchangeRate > 0
  const usd = hasRate ? toUsd(total, currency, exchangeRate as number) : null

  return (
    <div data-hpp-total-summary className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <SummaryRow label="Sous-total" value={formatAmount(subtotal, currency)} />
      {discountAmount > 0 && (
        <SummaryRow
          label={discountType === 'PERCENT' ? `Remise (${discount} %)` : 'Remise'}
          value={`− ${formatAmount(discountAmount, currency)}`}
          muted
        />
      )}
      {taxRate > 0 && <SummaryRow label={`TVA (${taxRate} %)`} value={formatAmount(taxAmount, currency)} muted />}
      <div data-hpp-total className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2.5">
        <span className="text-sm font-bold text-slate-900">TOTAL</span>
        <span className="text-lg font-bold text-slate-900">{formatAmount(total, currency)}</span>
      </div>
      {usd !== null && (
        <p className="mt-1 text-right text-xs text-slate-500">
          ≈ {formatAmount(usd, 'USD')} au taux de {formatRate(exchangeRate as number)}
        </p>
      )}
    </div>
  )
}
