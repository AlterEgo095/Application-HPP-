'use client'

/**
 * Phase 8H-2 — Vue calendrier mobile-first (liste groupée par jour).
 *
 * Bundle : composant lazy-loaded (dynamic ssr:false) — contrainte ≤ 250 KB.
 * Sources : GET /api/gestion/calendar (FollowUp + MassMessage MEETING, RBAC
 * scopé serveur, range ≤ 90 jours). Aucune PII — clientId seulement.
 *
 * Groupes : Aujourd'hui (highlight) · Demain · date formatée (UTC déterministe,
 * convention projet — zéro Intl runtime). Filtres type + statut FollowUp via
 * <CalendarFilterSheet />. Navigation Aujourd'hui / 7 jours / 30 jours.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarPlus, SlidersHorizontal } from 'lucide-react'
import { api, fmtDate } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { PullToRefresh } from '@/components/hpp/pull-to-refresh'
import { CalendarEventRow } from '@/components/hpp/calendar/calendar-event'
import { CalendarFilterSheet, type CalendarFilters } from '@/components/hpp/calendar/calendar-filter-sheet'
import type { CalendarEvent } from '@/lib/hpp-calendar'

export type CalendarRange = 'today' | '7d' | '30d'

const RANGES: { id: CalendarRange; label: string; days: number }[] = [
  { id: 'today', label: "Aujourd'hui", days: 1 },
  { id: '7d', label: '7 jours', days: 7 },
  { id: '30d', label: '30 jours', days: 30 },
]

/** Clé jour UTC déterministe (YYYY-MM-DD) — convention projet #418. */
function dayKey(iso: string): string {
  return iso.slice(0, 10)
}

function rangeWindow(range: CalendarRange, now = new Date()): { from: string; to: string } {
  const days = RANGES.find((r) => r.id === range)?.days ?? 7
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const end = new Date(start.getTime() + days * 86400_000 - 1)
  return { from: start.toISOString(), to: end.toISOString() }
}

function dayLabel(key: string, today: string, tomorrow: string): string {
  if (key === today) return "Aujourd'hui"
  if (key === tomorrow) return 'Demain'
  return fmtDate(`${key}T00:00:00.000Z`)
}

export default function CalendarView() {
  const [range, setRange] = useState<CalendarRange>('7d')
  const [events, setEvents] = useState<CalendarEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filters, setFilters] = useState<CalendarFilters>({ type: 'ALL', status: 'ALL' })
  const [sheetOpen, setSheetOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(() => {
    const { from, to } = rangeWindow(range)
    api<{ events: CalendarEvent[] }>(`/api/gestion/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .then((d) => {
        setEvents(d.events)
        setError(null)
      })
      .catch((e: Error) => setError(e.message || 'Erreur de chargement'))
  }, [range])

  useEffect(() => {
    load()
  }, [load])

  async function refresh() {
    setRefreshing(true)
    load()
    setTimeout(() => setRefreshing(false), 600)
  }

  const filtered = useMemo(() => {
    if (!events) return null
    return events.filter((e) => {
      if (filters.type === 'FOLLOWUP' && e.type !== 'FOLLOWUP') return false
      if (filters.type === 'MEETING' && e.type !== 'MEETING') return false
      if (e.type === 'FOLLOWUP' && filters.status !== 'ALL') {
        const done = e.done === true
        if (filters.status === 'DONE' && !done) return false
        if (filters.status === 'PENDING' && done) return false
      }
      return true
    })
  }, [events, filters])

  const groups = useMemo(() => {
    if (!filtered) return []
    const now = new Date()
    const today = dayKey(now.toISOString())
    const tomorrow = dayKey(new Date(now.getTime() + 86400_000).toISOString())
    const map = new Map<string, CalendarEvent[]>()
    for (const e of filtered) {
      const k = dayKey(e.date)
      const arr = map.get(k)
      if (arr) arr.push(e)
      else map.set(k, [e])
    }
    return [...map.entries()].map(([key, evts]) => ({ key, label: dayLabel(key, today, tomorrow), events: evts }))
  }, [filtered])

  const activeFilterCount = (filters.type !== 'ALL' ? 1 : 0) + (filters.status !== 'ALL' ? 1 : 0)

  return (
    <PullToRefresh onRefresh={refresh} disabled={refreshing}>
      <div className="space-y-4" data-testid="calendar-view">
        {/* Navigation période */}
        <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="tablist" aria-label="Période">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={range === r.id}
              data-testid={`range-${r.id}`}
              onClick={() => setRange(r.id)}
              className={`min-h-[36px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-colors ${
                range === r.id ? 'border-transparent bg-[#0B5FFF] text-white' : 'border-slate-300 bg-white text-slate-600'
              }`}
            >
              {r.label}
            </button>
          ))}
          <button
            type="button"
            data-testid="calendar-filter-btn"
            onClick={() => setSheetOpen(true)}
            aria-label="Filtres"
            className={`ml-auto inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
              activeFilterCount > 0 ? 'border-transparent bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-600'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
            Filtres{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
        </div>

        {error ? (
          <div data-testid="calendar-error" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error.includes('RANGE_TOO_LARGE') ? 'Période trop large (90 jours max).' : 'Impossible de charger le calendrier.'}
          </div>
        ) : filtered === null ? (
          <SkeletonList rows={5} />
        ) : groups.length === 0 ? (
          <div data-testid="calendar-empty">
            <EmptyState
              icon={CalendarPlus}
              title="Aucun événement sur cette période"
              description="Les tâches à venir et les réunions s'afficheront ici."
            />
          </div>
        ) : (
          <div className="space-y-5">
            {groups.map((g) => (
              <section key={g.key} aria-label={g.label}>
                <div
                  data-testid="calendar-day"
                  data-hpp-today={g.label === "Aujourd'hui" ? '1' : undefined}
                  className="mb-2 flex items-center gap-2"
                >
                  <h2
                    className={`text-sm font-bold ${
                      g.label === "Aujourd'hui" ? 'text-[#0B5FFF]' : 'text-slate-700'
                    }`}
                  >
                    {g.label}
                  </h2>
                  <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
                    {g.events.length}
                  </span>
                  {g.label === "Aujourd'hui" && <span className="h-px flex-1 bg-[#0B5FFF]/30" aria-hidden />}
                </div>
                <div className="space-y-2">
                  {g.events.map((e) => (
                    <CalendarEventRow key={`${e.type}-${e.id}`} event={e} isToday={g.label === "Aujourd'hui"} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        <CalendarFilterSheet open={sheetOpen} onOpenChange={setSheetOpen} filters={filters} onChange={setFilters} />
      </div>
    </PullToRefresh>
  )
}
