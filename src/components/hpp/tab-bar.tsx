'use client'

/**
 * TabBar (Phase 2 §3.2) — onglets horizontaux scrollables avec pilule animée CSS
 * (sans framer-motion — budget bundle).
 */
import { useRef } from 'react'

export function TabBar({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: string; label: string; badge?: number }[]
  active: string
  onChange: (id: string) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const activeIdx = Math.max(0, tabs.findIndex((t) => t.id === active))

  return (
    <div className="sticky top-0 z-10 -mx-4 border-b border-slate-200 bg-slate-100/95 backdrop-blur">
      <div ref={scroller} className="no-scrollbar flex gap-1 overflow-x-auto px-4 py-2" role="tablist">
        {tabs.map((t, i) => {
          const isActive = t.id === active
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(t.id)}
              className={`relative shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                isActive ? 'text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isActive && (
                <span
                  className="absolute inset-0 rounded-full bg-[#0B5FFF]"
                  style={{
                    transition: 'left 260ms cubic-bezier(0.22, 1, 0.36, 1), width 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                  data-hpp-tab-pill
                  aria-hidden
                />
              )}
              <span className="relative z-10 flex items-center gap-1">
                {t.label}
                {t.badge !== undefined && t.badge > 0 && (
                  <span className={`rounded-full px-1.5 text-[10px] font-bold ${isActive ? 'bg-white/25' : 'bg-slate-200 text-slate-700'}`}>
                    {t.badge}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
      <span className="sr-only" aria-hidden>{`onglet ${activeIdx + 1} sur ${tabs.length}`}</span>
    </div>
  )
}
