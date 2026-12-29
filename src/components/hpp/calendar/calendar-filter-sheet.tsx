'use client'

/**
 * Phase 8H-2 — BottomSheet filtres calendrier (type + statut FollowUp).
 * Réutilise <BottomSheet /> (pattern FilterSheet Phase 2).
 */
import { BottomSheet } from '@/components/hpp/bottom-sheet'

export interface CalendarFilters {
  /** 'ALL' | 'FOLLOWUP' | 'MEETING' */
  type: 'ALL' | 'FOLLOWUP' | 'MEETING'
  /** 'ALL' | 'PENDING' | 'DONE' — s'applique aux FollowUp */
  status: 'ALL' | 'PENDING' | 'DONE'
}

export function CalendarFilterSheet({
  open,
  onOpenChange,
  filters,
  onChange,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  filters: CalendarFilters
  onChange: (f: CalendarFilters) => void
}) {
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Filtres calendrier">
      <div className="space-y-4" data-testid="calendar-filter-sheet">
        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Type</p>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'ALL', label: 'Tout' },
              { id: 'FOLLOWUP', label: 'Tâches' },
              { id: 'MEETING', label: 'Réunions' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                data-hpp-filter-type={t.id}
                onClick={() => onChange({ ...filters, type: t.id as CalendarFilters['type'] })}
                className={`min-h-[36px] rounded-full px-3 py-1.5 text-xs font-semibold border ${
                  filters.type === t.id ? 'border-transparent bg-[#0B5FFF] text-white' : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Statut tâches</p>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'ALL', label: 'Tous' },
              { id: 'PENDING', label: 'En cours' },
              { id: 'DONE', label: 'Terminées' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                data-hpp-filter-status={s.id}
                onClick={() => onChange({ ...filters, status: s.id as CalendarFilters['status'] })}
                className={`min-h-[36px] rounded-full px-3 py-1.5 text-xs font-semibold border ${
                  filters.status === s.id ? 'border-transparent bg-[#0B5FFF] text-white' : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-2 pb-2">
          <button
            type="button"
            onClick={() => onChange({ type: 'ALL', status: 'ALL' })}
            className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold"
          >
            Réinitialiser
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="flex-[2] rounded-xl bg-[#0B5FFF] py-2.5 text-sm font-bold text-white"
          >
            Appliquer
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
