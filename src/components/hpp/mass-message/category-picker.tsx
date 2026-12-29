'use client'

/** Phase 8C — étape 1 du wizard : choix de la catégorie (D-P8C-1, 4 fixes). */
import { Megaphone, CalendarDays, Info, TriangleAlert } from 'lucide-react'
import { CATEGORY_META } from './constants'
import type { MassCategory } from '@/lib/hpp-mass-message'

const ICONS = { ANNOUNCEMENT: Megaphone, MEETING: CalendarDays, INFO: Info, ALERT: TriangleAlert } as const

export function CategoryPicker({ value, onChange }: { value: MassCategory | null; onChange: (c: MassCategory) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2" data-testid="mm-category-picker">
      {(Object.keys(CATEGORY_META) as MassCategory[]).map((cat) => {
        const meta = CATEGORY_META[cat]
        const Icon = ICONS[cat]
        const selected = value === cat
        return (
          <button
            key={cat}
            type="button"
            data-testid={`mm-cat-${cat}`}
            onClick={() => onChange(cat)}
            aria-pressed={selected}
            className={`flex flex-col items-start gap-1.5 rounded-2xl border p-3 text-left transition-transform active:scale-[0.98] ${
              selected ? 'border-transparent ring-2' : 'border-slate-200 bg-white'
            }`}
            style={selected ? { boxShadow: `0 0 0 2px ${meta.color}` } : undefined}
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: `${meta.color}18` }}>
              <Icon className="h-4 w-4" style={{ color: meta.color }} />
            </span>
            <span className="text-sm font-bold text-slate-900">{meta.label}</span>
            <span className="text-[10px] leading-tight text-slate-500">{meta.description}</span>
          </button>
        )
      })}
    </div>
  )
}
