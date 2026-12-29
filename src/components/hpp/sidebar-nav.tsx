'use client'

/**
 * SidebarNav — navigation latérale desktop (≥ 1024 px), Phase 8J §6.
 * Fond blanc, logo HPP, items navy, badge rouge, toggle thème en pied.
 */
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { LucideIcon } from 'lucide-react'
import { HPPLogoLockup } from '@/components/hpp/logo'
import { ThemeToggle } from '@/components/hpp/theme-toggle'
import { cn } from '@/lib/utils'

export interface SidebarTab {
  href: string
  label: string
  icon: LucideIcon
  badge?: number
}

export function SidebarNav({
  tabs,
  spaceLabel,
  spaceHref,
}: {
  tabs: SidebarTab[]
  spaceLabel: string
  spaceHref: string
}) {
  const pathname = usePathname()

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-gray-200 bg-white lg:flex dark:border-gray-800 dark:bg-gray-900">
      <div className="flex h-16 shrink-0 items-center border-b border-gray-100 px-5 dark:border-gray-800">
        <Link href={spaceHref} className="transition-opacity hover:opacity-80" aria-label={`${spaceLabel} — accueil`}>
          <HPPLogoLockup size={34} />
        </Link>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4" aria-label={`Navigation ${spaceLabel}`}>
        <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400">
          {spaceLabel}
        </p>
        {tabs.map((t) => {
          const active = pathname === t.href || pathname.startsWith(t.href + '/')
          const Icon = t.icon
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors duration-150',
                active
                  ? 'bg-navy-500/10 font-semibold text-navy-700 dark:bg-navy-400/15 dark:text-blue-200'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">{t.label}</span>
              {t.badge !== undefined && t.badge > 0 && (
                <span className="ml-auto min-w-5 rounded-full bg-red-500 px-1.5 text-center text-[10px] font-bold leading-4 text-white">
                  {t.badge > 9 ? '9+' : t.badge}
                </span>
              )}
              {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />}
            </Link>
          )
        })}
      </nav>

      <div className="shrink-0 border-t border-gray-100 p-3 dark:border-gray-800">
        <div className="flex items-center justify-between rounded-lg px-2 py-1">
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-400">
            HPP · v8J
          </span>
          <ThemeToggle />
        </div>
      </div>
    </aside>
  )
}
