'use client'

/** FilterSheet (Phase 2 §3.1) — BottomSheet filtres générique (statut, assigné, tags, overdue, période). */
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { TagInfo } from '@/components/hpp/tag-badge'
import { StaffOption } from '@/components/hpp/followup-card'

export interface ClientFilters {
  status: string | null // null = tous
  assignedTo: string | null // null = tous, 'me', 'none', userId
  tags: string[]
  overdueOnly: boolean
  dateRange: string | null // '7d' | '30d' | '90d' | null
  sort: string
}

export const SORT_OPTIONS = [
  { id: 'activity', label: 'Activité récente' },
  { id: 'name', label: 'Nom A-Z' },
  { id: 'createdAt', label: 'Date création' },
  { id: 'status', label: 'Statut' },
  { id: 'overdue', label: 'Tâches en retard' },
]

export function FilterSheet({
  open,
  onOpenChange,
  filters,
  onChange,
  staff,
  tags,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  filters: ClientFilters
  onChange: (f: ClientFilters) => void
  staff: StaffOption[]
  tags: TagInfo[]
}) {
  function toggleTag(t: string) {
    const next = filters.tags.includes(t) ? filters.tags.filter((x) => x !== t) : [...filters.tags, t]
    onChange({ ...filters, tags: next })
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Filtres">
      <div className="space-y-4">
        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Statut</p>
          <div className="flex flex-wrap gap-1.5">
            {[{ id: null, label: 'Tous' }, { id: 'ACTIVE', label: 'Actif' }, { id: 'PENDING', label: 'En attente' }, { id: 'REJECTED', label: 'Rejeté' }, { id: 'ARCHIVED', label: 'Archivé' }].map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => onChange({ ...filters, status: s.id })}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold border ${
                  filters.status === s.id ? 'border-transparent bg-[#0B5FFF] text-white' : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Assigné</p>
          <div className="flex flex-wrap gap-1.5">
            {[{ id: null, label: 'Tous' }, { id: 'me', label: 'Moi' }, { id: 'none', label: 'Non assigné' }, ...staff.map((s) => ({ id: s.id, label: s.name }))].map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => onChange({ ...filters, assignedTo: s.id })}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold border ${
                  filters.assignedTo === s.id ? 'border-transparent bg-[#0B5FFF] text-white' : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        {tags.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Tags</p>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => {
                const on = filters.tags.includes(t.tag)
                return (
                  <button
                    key={t.tag}
                    type="button"
                    onClick={() => toggleTag(t.tag)}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border"
                    style={
                      on
                        ? { backgroundColor: t.color, color: '#fff', borderColor: 'transparent' }
                        : { backgroundColor: `${t.color}1A`, color: t.color, borderColor: 'transparent' }
                    }
                  >
                    {t.tag}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-sm text-slate-700">Avec tâches en retard seulement</span>
          <input
            type="checkbox"
            checked={filters.overdueOnly}
            onChange={(e) => onChange({ ...filters, overdueOnly: e.target.checked })}
            className="h-5 w-5 rounded border-slate-300 text-[#0B5FFF]"
          />
        </div>
        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Date création</p>
          <div className="flex flex-wrap gap-1.5">
            {[{ id: null, label: 'Tout' }, { id: '7d', label: '7j' }, { id: '30d', label: '30j' }, { id: '90d', label: '90j' }].map((d) => (
              <button
                key={d.label}
                type="button"
                onClick={() => onChange({ ...filters, dateRange: d.id })}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold border ${
                  filters.dateRange === d.id ? 'border-transparent bg-[#0B5FFF] text-white' : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Tri</p>
          <select
            value={filters.sort}
            onChange={(e) => onChange({ ...filters, sort: e.target.value })}
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
          >
            {SORT_OPTIONS.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </div>
        <div className="flex gap-2 pb-2">
          <button
            type="button"
            onClick={() => onChange({ status: null, assignedTo: null, tags: [], overdueOnly: false, dateRange: null, sort: 'activity' })}
            className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold"
          >
            Réinitialiser
          </button>
          <button type="button" onClick={() => onOpenChange(false)} className="flex-[2] rounded-xl bg-[#0B5FFF] py-2.5 text-sm font-bold text-white">
            Appliquer
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
