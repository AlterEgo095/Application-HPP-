'use client'

/**
 * AppHeader — titre + actions, sticky, blur (§6.2).
 */
import Link from 'next/link'
import { ArrowLeft, type LucideIcon } from 'lucide-react'

export function AppHeader({
  title,
  backHref,
  actionIcon: Action,
  actionHref,
  actionLabel,
}: {
  title: string
  backHref?: string
  actionIcon?: LucideIcon
  actionHref?: string
  actionLabel?: string
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/85 backdrop-blur-md" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="mx-auto flex w-full max-w-6xl items-center gap-2 px-4 py-3 lg:px-0">
        {backHref && (
          <Link
            href={backHref}
            aria-label="Retour"
            className="rounded-full p-2 text-slate-600 active:scale-95 transition-transform hover:bg-slate-100"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
        )}
        <h1 className="flex-1 truncate text-lg font-semibold text-slate-900">{title}</h1>
        {Action && actionHref && (
          <Link
            href={actionHref}
            aria-label={actionLabel ?? 'Action'}
            className="rounded-full p-2 text-slate-600 active:scale-95 transition-transform hover:bg-slate-100"
          >
            <Action className="h-5 w-5" />
          </Link>
        )}
      </div>
    </header>
  )
}
