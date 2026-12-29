'use client'

/**
 * /gestion/pipeline — Kanban mobile 4 colonnes (Phase 2 §3.3).
 * Swipe gauche TRIAGED, swipe droite ARCHIVED, tap → détail, conversion
 * avec recherche auto + déduplication (DedupeDialog), filtres, machine stricte.
 */
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { SlidersHorizontal, RefreshCw, Archive } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { SwipeableRow } from '@/components/hpp/swipeable-row'
import { PullToRefresh } from '@/components/hpp/pull-to-refresh'
import { PipelineCard, type PipelineCardData } from '@/components/hpp/pipeline-card'
const DedupeDialog = dynamic(() => import('@/components/hpp/dedupe-dialog').then((m) => m.DedupeDialog), { ssr: false })
import type { ConvertMatches } from '@/components/hpp/dedupe-dialog'

interface Column {
  status: string
  items: PipelineCardData[]
  count: number
}

const COLUMN_LABELS: Record<string, string> = {
  NEW: 'Nouvelles',
  TRIAGED: 'Triées',
  CONVERTED: 'Converties',
  ARCHIVED: 'Archivées',
}

const NEXT_STATUS: Record<string, string | null> = {
  NEW: 'TRIAGED',
  TRIAGED: 'CONVERTED',
  CONVERTED: null,
  ARCHIVED: null,
}

export default function PipelinePage() {
  const [columns, setColumns] = useState<Column[] | null>(null)
  const [detail, setDetail] = useState<PipelineCardData | null>(null)
  const [convertTarget, setConvertTarget] = useState<PipelineCardData | null>(null)
  const [matches, setMatches] = useState<ConvertMatches | null>(null)
  const [filters, setFilters] = useState<{ source?: string; dateRange?: string; duplicatesOnly?: boolean }>({})
  const [showFilter, setShowFilter] = useState(false)
  const [archiveTarget, setArchiveTarget] = useState<PipelineCardData | null>(null)
  const [archiveReason, setArchiveReason] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(() => {
    const sp = new URLSearchParams()
    if (filters.source) sp.set('source', filters.source)
    if (filters.dateRange) sp.set('dateRange', filters.dateRange)
    if (filters.duplicatesOnly) sp.set('duplicatesOnly', '1')
    api<{ columns: Column[] }>(`/api/gestion/pipeline?${sp}`)
      .then((d) => setColumns(d.columns))
      .catch(() => setColumns([]))
  }, [filters])

  useEffect(() => {
    load()
  }, [load])

  async function refresh() {
    setRefreshing(true)
    try {
      const sp = new URLSearchParams()
      if (filters.source) sp.set('source', filters.source)
      if (filters.dateRange) sp.set('dateRange', filters.dateRange)
      if (filters.duplicatesOnly) sp.set('duplicatesOnly', '1')
      const d = await api<{ columns: Column[] }>(`/api/gestion/pipeline?${sp}`)
      setColumns(d.columns)
    } catch {
      /* garde l'état */
    }
    setRefreshing(false)
  }

  async function transition(r: PipelineCardData, to: string, reason?: string) {
    try {
      await api(`/api/gestion/pipeline/${r.id}`, { method: 'PATCH', body: JSON.stringify({ from: r.status, to, reason }) })
      toast(`${r.reference} → ${to}`)
      load()
    } catch (e) {
      toast.error('Transition refusée', { description: e instanceof Error ? e.message : '' })
    }
  }

  async function openConvert(r: PipelineCardData) {
    setConvertTarget(r)
    setMatches(null)
    try {
      const d = await api<{ matches: ConvertMatches }>(`/api/gestion/pipeline/${r.id}/convert`)
      setMatches(d.matches)
    } catch {
      setMatches({ clientByEmail: null, clientByPhone: null, otherRequests: [] })
    }
  }

  async function confirmConvert(decision: { mode: 'merge' | 'create' | 'cancel'; mergeWithClientId?: string; reason?: string }) {
    if (!convertTarget) return
    await api<{ clientId: string; clientName?: string }>(`/api/gestion/pipeline/${convertTarget.id}/convert`, {
      method: 'POST',
      body: JSON.stringify(decision),
    })
    toast(decision.mode === 'merge' ? 'Demande fusionnée' : 'Client créé', { description: `${convertTarget.reference} converti` })
    load()
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Pipeline</h1>
          <p className="text-xs text-slate-500">{(columns ?? []).reduce((acc, c) => acc + c.count, 0)} demande(s)</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={refresh} aria-label="Rafraîchir" className="rounded-full bg-white p-2.5 shadow-sm">
            <RefreshCw className={`h-4 w-4 text-slate-700 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button type="button" onClick={() => setShowFilter(true)} aria-label="Filtres" className="rounded-full bg-white p-2.5 shadow-sm">
            <SlidersHorizontal className="h-4 w-4 text-slate-700" />
          </button>
        </div>
      </div>

      <PullToRefresh onRefresh={refresh}>
        {columns === null ? (
          <SkeletonList rows={6} />
        ) : (
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-4" data-hpp-pipeline-board>
            {columns.map((col) => (
              <section
                key={col.status}
                data-hpp-pipeline-column={col.status}
                className="w-72 shrink-0 rounded-2xl bg-white/70 p-2.5 shadow-sm"
              >
                <header className="mb-2 flex items-center justify-between px-1">
                  <h2 className="text-sm font-bold text-slate-800">{COLUMN_LABELS[col.status] ?? col.status}</h2>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    col.status === 'NEW' ? 'bg-blue-100 text-[#0B5FFF]' : col.status === 'TRIAGED' ? 'bg-amber-100 text-amber-800' : col.status === 'CONVERTED' ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-600'
                  }`}>{col.count}</span>
                </header>
                <div className="no-scrollbar max-h-[65vh] space-y-2.5 overflow-y-auto">
                  {col.items.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">Vide</p>
                  ) : (
                    col.items.map((r) => (
                      <div key={r.id}>
                        {col.status === 'NEW' && (
                          <SwipeableRow
                            testId={`pipeline-${r.id}`}
                            leftAction={{ label: 'Archiver', icon: <Archive className="h-4 w-4" />, bg: 'bg-red-500 text-white', onAction: () => setArchiveTarget(r) }}
                            rightAction={NEXT_STATUS[r.status] ? { label: NEXT_STATUS[r.status]!, icon: <span />, bg: 'bg-[#0B5FFF] text-white', onAction: () => transition(r, NEXT_STATUS[r.status]!) } : undefined}
                          >
                            <PipelineCard r={{ ...r, onConvert: () => openConvert(r) }} />
                          </SwipeableRow>
                        )}
                        {col.status === 'TRIAGED' && (
                          <SwipeableRow
                            testId={`pipeline-${r.id}`}
                            leftAction={{ label: 'Archiver', icon: <Archive className="h-4 w-4" />, bg: 'bg-red-500 text-white', onAction: () => setArchiveTarget(r) }}
                            rightAction={{ label: 'Convertir', icon: <span />, bg: 'bg-green-600 text-white', onAction: () => openConvert(r) }}
                          >
                            <PipelineCard r={{ ...r, onConvert: () => openConvert(r) }} />
                          </SwipeableRow>
                        )}
                        {col.status !== 'NEW' && col.status !== 'TRIAGED' && (
                          <PipelineCard r={r} />
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            ))}
          </div>
        )}
      </PullToRefresh>

      {/* Détail tap → BottomSheet */}
      <BottomSheet open={detail !== null} onOpenChange={(v) => { if (!v) setDetail(null) }} title={detail?.reference ?? ''}>
        {detail && (
          <div className="space-y-2 pb-2">
            <p className="font-semibold text-slate-900">{detail.name}</p>
            <p className="text-sm text-slate-600">{detail.email ?? detail.contact}</p>
            <p className="text-sm text-slate-600">{detail.service}{detail.destination ? ` → ${detail.destination}` : ''}</p>
            <div className="flex flex-wrap gap-2 pt-2">
              {(detail.status === 'NEW' || detail.status === 'TRIAGED') && (
                <button type="button" onClick={() => { const d = detail; setDetail(null); openConvert(d) }} className="flex-1 rounded-xl bg-[#0B5FFF] py-2.5 text-sm font-bold text-white">Convertir</button>
              )}
              {NEXT_STATUS[detail.status] && (
                <button type="button" onClick={() => { transition(detail, NEXT_STATUS[detail.status]!); setDetail(null) }} className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold">Avancer → {NEXT_STATUS[detail.status]}</button>
              )}
              {detail.status !== 'ARCHIVED' && (
                <button type="button" onClick={() => { const d = detail; setDetail(null); setArchiveTarget(d) }} className="flex-1 rounded-xl border border-red-200 py-2.5 text-sm font-semibold text-red-700">Archiver</button>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Conversion + dédup */}
      <DedupeDialog
        open={convertTarget !== null}
        onOpenChange={(v) => { if (!v) setConvertTarget(null) }}
        reference={convertTarget?.reference ?? ''}
        matches={matches}
        onConfirm={confirmConvert}
      />

      {/* Archivage avec raison */}
      <BottomSheet open={archiveTarget !== null} onOpenChange={(v) => { if (!v) setArchiveTarget(null) }} title={`Archiver ${archiveTarget?.reference ?? ''}`}>
        <div className="space-y-3 pb-2">
          <p className="text-sm text-slate-600">Raison de l&apos;archivage (obligatoire) :</p>
          <textarea value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} rows={2} className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]" />
          <button
            type="button"
            onClick={async () => {
              if (archiveTarget && archiveReason.trim().length >= 3) {
                await transition(archiveTarget, 'ARCHIVED', archiveReason.trim())
                setArchiveTarget(null)
                setArchiveReason('')
              }
            }}
            disabled={archiveReason.trim().length < 3}
            className="w-full rounded-xl bg-red-600 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            Archiver
          </button>
        </div>
      </BottomSheet>

      {/* Filtres */}
      <BottomSheet open={showFilter} onOpenChange={setShowFilter} title="Filtres pipeline">
        <div className="space-y-3 pb-2">
          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Source</p>
            <div className="flex flex-wrap gap-1.5">
              {[{ v: undefined, l: 'Toutes' }, { v: 'WEB', l: 'Contact form' }, { v: 'QR_MIGRATION', l: 'QR legacy' }].map((s) => (
                <button
                  key={s.l}
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, source: s.v }))}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold border ${filters.source === s.v ? 'border-transparent bg-[#0B5FFF] text-white' : 'border-slate-300 bg-white text-slate-600'}`}
                >
                  {s.l}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Date</p>
            <div className="flex flex-wrap gap-1.5">
              {[{ v: undefined, l: 'Tout' }, { v: '7d', l: '7j' }, { v: '30d', l: '30j' }, { v: '90d', l: '90j' }].map((s) => (
                <button
                  key={s.l}
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, dateRange: s.v }))}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold border ${filters.dateRange === s.v ? 'border-transparent bg-[#0B5FFF] text-white' : 'border-slate-300 bg-white text-slate-600'}`}
                >
                  {s.l}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center justify-between text-sm text-slate-700">
            Doublons seulement
            <input type="checkbox" checked={filters.duplicatesOnly ?? false} onChange={(e) => setFilters((f) => ({ ...f, duplicatesOnly: e.target.checked }))} className="h-5 w-5 rounded border-slate-300" />
          </label>
          <button type="button" onClick={() => setShowFilter(false)} className="w-full rounded-xl bg-[#0B5FFF] py-2.5 text-sm font-bold text-white">Appliquer</button>
        </div>
      </BottomSheet>

      <p className="pb-4 text-center text-[10px] text-slate-400">
        Machine : NEW → TRIAGED → CONVERTED → ARCHIVED — transitions invalides refusées côté serveur.
        <br />
        <Link href="/gestion/dashboard" className="underline">← Tableau de bord</Link>
      </p>
    </div>
  )
}
