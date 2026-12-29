'use client'

/**
 * EmptyState illustré + CTA et SkeletonList (§6.2) — jamais de spinner plein écran.
 * Phase 8J : illustration fine (navy + accent red), CTA navy, variants de skeleton.
 */
import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export function EmptyState({
  icon: Icon,
  title,
  description,
  ctaHref,
  ctaLabel,
  className,
  size = 'md',
}: {
  icon: LucideIcon
  title: string
  description?: string
  ctaHref?: string
  ctaLabel?: string
  className?: string
  size?: 'sm' | 'md'
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-300 bg-gray-50 px-6 text-center dark:border-gray-700 dark:bg-gray-900/40',
        size === 'sm' ? 'py-8' : 'py-14',
        className
      )}
    >
      <div className="relative mb-4">
        <div className="absolute inset-0 rounded-full bg-navy-500/10 blur-xl" aria-hidden="true" />
        <div className="relative flex items-center justify-center rounded-2xl border border-gray-200 bg-white p-3.5 shadow-elevation-1 dark:border-gray-700 dark:bg-gray-800">
          <Icon className="h-6 w-6 text-navy-500" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />
      </div>
      <p className="text-[15px] font-semibold text-gray-900 dark:text-gray-100">{title}</p>
      {description && (
        <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-gray-500 dark:text-gray-400">
          {description}
        </p>
      )}
      {ctaHref && ctaLabel && (
        <Link
          href={ctaHref}
          className="mt-4 inline-flex h-9 items-center justify-center rounded-lg bg-navy-500 px-4 text-sm font-semibold text-white shadow-elevation-1 transition-colors hover:bg-navy-600 active:scale-[0.98]"
        >
          {ctaLabel}
        </Link>
      )}
    </div>
  )
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Skeleton className="h-9 w-9 rounded-full" />
              <div className="space-y-1.5">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <Skeleton className="mt-3 h-3 w-40" />
          <Skeleton className="mt-2 h-3 w-24" />
        </div>
      ))}
    </div>
  )
}

export function SkeletonTable({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900" aria-hidden="true">
      <div className="flex gap-4 border-b border-gray-100 bg-gray-50 px-4 py-3 dark:border-gray-800 dark:bg-gray-800/60">
        {Array.from({ length: columns }).map((_, c) => (
          <Skeleton key={c} className="h-3 w-20" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-4 border-b border-gray-100 px-4 py-3.5 last:border-0 dark:border-gray-800">
          {Array.from({ length: columns }).map((_, c) => (
            <Skeleton key={c} className="h-3.5 w-24" />
          ))}
        </div>
      ))}
    </div>
  )
}
