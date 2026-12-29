'use client'

/** KpiCard (Phase 2 §3.4 · restylé Phase 8J) — icône navy, valeur 28 px, delta, sparkline optionnelle. */
import type { LucideIcon } from 'lucide-react'
import { TrendingUp, TrendingDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export function KpiCard({
  label,
  value,
  icon: Icon,
  delta,
  tone = 'default',
  testId,
  href,
  sub,
  spark,
}: {
  label: string
  value: string | number
  icon: LucideIcon
  delta?: number | null
  tone?: 'default' | 'danger' | 'success' | 'warning'
  testId?: string
  href?: string
  sub?: string
  spark?: number[]
}) {
  const iconTone =
    tone === 'danger'
      ? 'bg-red-500/10 text-red-600'
      : tone === 'success'
        ? 'bg-green-500/10 text-green-700'
        : tone === 'warning'
          ? 'bg-amber-500/10 text-amber-700'
          : 'bg-navy-500/10 text-navy-600'

  const inner = (
    <div
      data-hpp-kpi-card={testId ?? label}
      className={cn(
        'group relative overflow-hidden rounded-xl border border-gray-200 bg-white p-4 shadow-elevation-1 transition-all duration-150',
        href && 'hover:border-gray-300 hover:shadow-elevation-2',
        tone === 'danger' && 'border-red-200'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase leading-tight tracking-wide text-gray-500">{label}</span>
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', iconTone)}>
          <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
      </div>

      <p
        data-hpp-kpi-value
        className="hpp-num mt-2 text-[28px] font-bold leading-none tracking-tight text-gray-900"
      >
        {value}
      </p>

      {sub && <p className="mt-1.5 text-[11px] leading-snug text-gray-500">{sub}</p>}

      {delta !== undefined && delta !== null && (
        <p
          className={cn(
            'mt-1.5 flex items-center gap-0.5 text-[11px] font-semibold',
            delta >= 0 ? 'text-green-700' : 'text-red-700'
          )}
        >
          {delta >= 0 ? <TrendingUp className="h-3 w-3" aria-hidden="true" /> : <TrendingDown className="h-3 w-3" aria-hidden="true" />}
          {delta >= 0 ? '+' : ''}
          {delta}% <span className="font-normal text-gray-400">vs période précédente</span>
        </p>
      )}

      {spark && spark.length > 1 && <Sparkline data={spark} />}
    </div>
  )

  return href ? (
    <a href={href} className="block active:scale-[0.99] transition-transform">
      {inner}
    </a>
  ) : (
    inner
  )
}

/** Sparkline SVG minimaliste (aucune dépendance chart). */
function Sparkline({ data }: { data: number[] }) {
  const w = 96
  const h = 24
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w
    const y = h - 2 - ((v - min) / range) * (h - 4)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`} className="mt-2 h-6 w-full" preserveAspectRatio="none">
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-navy-400"
      />
    </svg>
  )
}
