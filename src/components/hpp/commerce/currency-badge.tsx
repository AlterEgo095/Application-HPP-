'use client'

/**
 * CurrencyBadge (Phase 3) — USD ou CDF ; en CDF le taux de change est
 * affiché en suffixe + tooltip « 1 USD ≈ X CDF ».
 */
import { Badge } from '@/components/ui/badge'
import { formatRate } from '@/lib/hpp-money'

export function CurrencyBadge({
  currency,
  exchangeRate,
  className = '',
}: {
  currency: string
  exchangeRate?: number | null
  className?: string
}) {
  const isCdf = currency === 'CDF'
  const hasRate = isCdf && exchangeRate !== null && exchangeRate !== undefined && Number.isFinite(exchangeRate) && exchangeRate > 0
  return (
    <Badge
      variant="outline"
      title={hasRate ? `1 USD ≈ ${formatRate(exchangeRate as number)} CDF` : undefined}
      className={`font-semibold ${isCdf ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-blue-50 text-[#003087] border-blue-200'} ${className}`}
    >
      {currency}
      {hasRate && (
        <span className="font-medium opacity-80" aria-label={`Taux : 1 USD ≈ ${formatRate(exchangeRate as number)} CDF`}>
          · {formatRate(exchangeRate as number)}
        </span>
      )}
    </Badge>
  )
}
