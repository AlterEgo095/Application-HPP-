'use client'

/**
 * BottomNav — tab bar mobile premium avec safe-area, indicateur animé, badges (§6.2).
 */
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { LucideIcon } from 'lucide-react'

export interface NavTab {
  href: string
  label: string
  icon: LucideIcon
  badge?: number
}

export function BottomNav({ tabs, dark = false }: { tabs: NavTab[]; dark?: boolean }) {
  const pathname = usePathname()
  return (
    <nav
      aria-label="Navigation principale"
      className={`fixed inset-x-0 bottom-0 z-40 border-t ${
        dark ? 'bg-slate-950/90 border-slate-800' : 'bg-white/90 border-slate-200'
      } backdrop-blur-md`}
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className="mx-auto flex max-w-lg items-stretch justify-around">
        {tabs.map((t) => {
          const active = pathname === t.href || pathname.startsWith(t.href + '/')
          const Icon = t.icon
          return (
            <li key={t.href} className="flex-1">
              <Link
                href={t.href}
                aria-current={active ? 'page' : undefined}
                className="relative flex flex-col items-center gap-1 px-2 py-2.5 text-[11px] font-medium active:scale-[0.97] transition-transform"
              >
                {active && (
                  <span
                    className={`absolute -top-px h-0.5 w-8 rounded-full ${dark ? 'bg-blue-400' : 'bg-[#0B5FFF]'}`}
                  />
                )}
                <span className="relative">
                  <Icon className={`h-5 w-5 ${active ? (dark ? 'text-blue-400' : 'text-[#0B5FFF]') : dark ? 'text-slate-400' : 'text-slate-500'}`} />
                  {t.badge !== undefined && t.badge > 0 && (
                    <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-[#E5484D] px-1 text-[10px] font-semibold leading-4 text-white">
                      {t.badge > 9 ? '9+' : t.badge}
                    </span>
                  )}
                </span>
                <span className={active ? (dark ? 'text-blue-400' : 'text-[#0B5FFF]') : dark ? 'text-slate-400' : 'text-slate-500'}>
                  {t.label}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
