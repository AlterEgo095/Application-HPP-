'use client'

/**
 * /gestion/audit — Journal d'audit global (Phase 7.5 GAP-ADMIN-2, ADMIN only).
 * Filtres combinables (BottomSheet), infinite scroll cursor-based, export CSV
 * (1/min), highlight rouge actions critiques, pull-to-refresh léger.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { SlidersHorizontal, Download, X, ShieldAlert, Loader2, ScrollText } from 'lucide-react'
import { AppHeader } from '@/components/hpp/app-header'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { AuditRow, type AuditItem } from '@/components/hpp/audit/audit-row'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/hpp-client'
import { toast } from 'sonner'

interface Facets {
  actions: { action: string; count: number }[]
  entities: string[]
  staff: { id: string; name: string; role: string }[]
}

interface AuditPageRes {
  items: AuditItem[]
  nextCursor: string | null
}

interface Filters {
  actorId: string
  action: string
  entity: string
  entityId: string
  period: '24h' | '7j' | '30j' | '90j' | 'all'
  search: string
  critical: boolean
}

const PERIOD_MS: Record<Exclude<Filters['period'], 'all'>, number> = {
  '24h': 86_400_000,
  '7j': 7 * 86_400_000,
  '30j': 30 * 86_400_000,
  '90j': 90 * 86_400_000,
}

const DEFAULT_FILTERS: Filters = { actorId: '', action: '', entity: '', entityId: '', period: '7j', search: '', critical: false }

function filtersToQuery(f: Filters, cursor?: string | null): string {
  const sp = new URLSearchParams()
  if (f.actorId) sp.set('actorId', f.actorId)
  if (f.action) sp.set('action', f.action)
  if (f.entity) sp.set('entity', f.entity)
  if (f.entityId) sp.set('entityId', f.entityId)
  if (f.period !== 'all') sp.set('dateFrom', new Date(Date.now() - PERIOD_MS[f.period]).toISOString())
  if (f.search) sp.set('search', f.search)
  if (f.critical) sp.set('critical', 'true')
  if (cursor) sp.set('cursor', cursor)
  return sp.toString()
}

export default function GestionAuditPage() {
  const [items, setItems] = useState<AuditItem[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [facets, setFacets] = useState<Facets | null>(null)
  const [showFilters, setShowFilters] = useState(false)
  const [draft, setDraft] = useState<Filters>(DEFAULT_FILTERS)
  const [applied, setApplied] = useState<Filters>(DEFAULT_FILTERS)
  const sentinelRef = useRef<HTMLDivElement>(null)

  const loadFirst = useCallback(async (f: Filters) => {
    setError(null)
    try {
      const page = await api<AuditPageRes>(`/api/gestion/audit?${filtersToQuery(f)}`)
      setItems(page.items)
      setCursor(page.nextCursor)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Accès refusé')
      setItems(null)
    }
  }, [])

  useEffect(() => {
    void loadFirst(applied)
    api<Facets>('/api/gestion/audit/facets')
      .then(setFacets)
      .catch(() => {})
  }, [applied, loadFirst])

  // Infinite scroll (IntersectionObserver sur sentinel)
  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page = await api<AuditPageRes>(`/api/gestion/audit?${filtersToQuery(applied, cursor)}`)
      setItems((prev) => [...(prev ?? []), ...page.items])
      setCursor(page.nextCursor)
    } catch (e) {
      toast.error('Chargement suite impossible', { description: e instanceof Error ? e.message : '' })
    } finally {
      setLoadingMore(false)
    }
  }, [cursor, loadingMore, applied])

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) void loadMore()
      },
      { rootMargin: '200px' },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [loadMore])

  async function exportCsv() {
    const q = filtersToQuery(applied)
    try {
      const res = await fetch(`/api/gestion/audit/export?${q}`)
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.message ?? `Erreur ${res.status}`)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `audit-${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)
      toast('Export CSV téléchargé')
    } catch (e) {
      toast.error('Export impossible', { description: e instanceof Error ? e.message : '' })
    }
  }

  function applyFilters() {
    setApplied(draft)
    setShowFilters(false)
  }

  const filtersActive =
    applied.actorId || applied.action || applied.entity || applied.entityId || applied.period !== '7j' || applied.search || applied.critical

  if (error) {
    return (
      <div className="space-y-4">
        <AppHeader title="Journal d'audit" backHref="/gestion/more" />
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200" data-testid="audit-forbidden">
          <ScrollText className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-700">Accès réservé aux ADMIN</p>
          <p className="mt-1 text-xs text-slate-400">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <AppHeader title="Journal d'audit" backHref="/gestion/more" />

      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          className="h-11 flex-1 rounded-xl bg-white"
          data-testid="audit-filters-btn"
          onClick={() => {
            setDraft(applied)
            setShowFilters(true)
          }}
        >
          <SlidersHorizontal className="h-4 w-4" /> Filtres
          {filtersActive ? ' ·' : ''}
        </Button>
        <Button
          variant="outline"
          className="h-11 rounded-xl bg-white"
          aria-label="Exporter en CSV"
          data-testid="audit-export-btn"
          onClick={exportCsv}
        >
          <Download className="h-4 w-4" /> CSV
        </Button>
      </div>

      {/* chips filtres actifs */}
      {filtersActive ? (
        <div className="flex flex-wrap gap-2" data-testid="audit-filter-chips">
          {applied.critical && (
            <button className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-3 py-1 text-xs font-semibold text-rose-700" onClick={() => setApplied((f) => ({ ...f, critical: false }))}>
              <ShieldAlert className="h-3 w-3" /> Critiques <X className="h-3 w-3" />
            </button>
          )}
          {applied.action && (
            <button className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700" onClick={() => setApplied((f) => ({ ...f, action: '' }))}>
              {applied.action} <X className="h-3 w-3" />
            </button>
          )}
          {applied.actorId && (
            <button className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700" onClick={() => setApplied((f) => ({ ...f, actorId: '' }))}>
              {facets?.staff.find((s) => s.id === applied.actorId)?.name ?? 'Acteur'} <X className="h-3 w-3" />
            </button>
          )}
          {applied.entity && (
            <button className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700" onClick={() => setApplied((f) => ({ ...f, entity: '' }))}>
              {applied.entity} <X className="h-3 w-3" />
            </button>
          )}
          {applied.period !== '7j' && (
            <button className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700" onClick={() => setApplied((f) => ({ ...f, period: '7j' }))}>
              Période : {applied.period} <X className="h-3 w-3" />
            </button>
          )}
        </div>
      ) : null}

      {/* Liste */}
      {items === null && (
        <div className="space-y-2.5">
          <div className="h-20 animate-pulse rounded-2xl bg-white" />
          <div className="h-20 animate-pulse rounded-2xl bg-white" />
        </div>
      )}
      {items !== null && items.length === 0 && (
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200" data-testid="audit-empty">
          <ScrollText className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm text-slate-500">Aucune entrée pour ces filtres</p>
        </div>
      )}
      <ul className="space-y-2.5" data-testid="audit-list">
        {(items ?? []).map((it) => (
          <AuditRow key={it.id} item={it} />
        ))}
      </ul>
      <div ref={sentinelRef} className="h-10" />
      {loadingMore && (
        <div className="flex justify-center py-2">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      )}
      {!cursor && items !== null && items.length > 0 && (
        <p className="pb-2 text-center text-[11px] text-slate-400">Fin du journal (100 lignes max / page)</p>
      )}

      {/* Sheet filtres */}
      <BottomSheet open={showFilters} onOpenChange={setShowFilters} title="Filtres du journal">
        <div className="space-y-4 pt-2 pb-6" data-testid="audit-filter-sheet">
          <div className="space-y-1.5">
            <Label>Acteur</Label>
            <select
              data-testid="audit-filter-actor"
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
              value={draft.actorId}
              onChange={(e) => setDraft((d) => ({ ...d, actorId: e.target.value }))}
            >
              <option value="">Tous les acteurs</option>
              {facets?.staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.role})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label>Action</Label>
            <select
              data-testid="audit-filter-action"
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
              value={draft.action}
              onChange={(e) => setDraft((d) => ({ ...d, action: e.target.value }))}
            >
              <option value="">Toutes les actions</option>
              {facets?.actions.map((a) => (
                <option key={a.action} value={a.action}>
                  {a.action} ({a.count})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label>Entité</Label>
            <select
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
              value={draft.entity}
              onChange={(e) => setDraft((d) => ({ ...d, entity: e.target.value }))}
            >
              <option value="">Toutes les entités</option>
              {facets?.entities.map((en) => (
                <option key={en} value={en}>
                  {en}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label>Recherche dans les métadonnées</Label>
            <Input
              placeholder="ex : email, référence…"
              value={draft.search}
              onChange={(e) => setDraft((d) => ({ ...d, search: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Période</Label>
            <div className="grid grid-cols-5 gap-1.5">
              {(['24h', '7j', '30j', '90j', 'all'] as Filters['period'][]).map((p) => (
                <button
                  key={p}
                  onClick={() => setDraft((d) => ({ ...d, period: p }))}
                  className={`rounded-xl border px-1 py-2 text-xs font-semibold ${draft.period === p ? 'border-[#0B5FFF] bg-blue-50 text-[#0B5FFF]' : 'border-slate-200 text-slate-600'}`}
                >
                  {p === 'all' ? 'Tout' : p}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            data-testid="audit-filter-critical"
            onClick={() => setDraft((d) => ({ ...d, critical: !d.critical }))}
            className={`flex w-full items-center justify-between rounded-xl border p-3 ${draft.critical ? 'border-rose-300 bg-rose-50' : 'border-slate-200'}`}
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              <ShieldAlert className={`h-4 w-4 ${draft.critical ? 'text-rose-600' : 'text-slate-400'}`} />
              Actions critiques seulement
            </span>
            <span className={`h-5 w-9 rounded-full p-0.5 transition-colors ${draft.critical ? 'bg-rose-500' : 'bg-slate-300'}`}>
              <span className={`block h-4 w-4 rounded-full bg-white transition-transform ${draft.critical ? 'translate-x-4' : ''}`} />
            </span>
          </button>
          <Button className="h-11 w-full rounded-xl bg-[#0B5FFF] font-semibold hover:bg-[#0950e0]" onClick={applyFilters}>
            Appliquer les filtres
          </Button>
        </div>
      </BottomSheet>
    </div>
  )
}
