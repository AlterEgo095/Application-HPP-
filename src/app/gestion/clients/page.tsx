'use client'

/**
 * /gestion/clients — liste mobile complète (Phase 2 §3.1).
 * Recherche 300ms, FilterSheet, tri, infinite scroll 20/page, swipe archiver/assigner,
 * long press menu, multi-select + actions en masse, export/import CSV, création,
 * offline lecture seule (cache IndexedDB).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Search, SlidersHorizontal, Plus, MoreVertical, Download,
  Archive, UserPlus, Users, Loader2, CheckCircle2, XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/hpp-client'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { StatusPill } from '@/components/hpp/status-pill'
const ClientsImportSheet = dynamic(() => import('@/components/hpp/clients-import-sheet'), { ssr: false })
const ClientContextMenu = dynamic(() => import('@/components/hpp/client-context-menu'), { ssr: false })
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { SwipeableRow } from '@/components/hpp/swipeable-row'
import { PullToRefresh } from '@/components/hpp/pull-to-refresh'
import { ClientRowLink, type ClientRowData } from '@/components/hpp/client-row'
import type { ClientFilters } from '@/components/hpp/filter-sheet'
const FilterSheet = dynamic(() => import('@/components/hpp/filter-sheet').then((m) => m.FilterSheet), { ssr: false })
import type { BulkAction } from '@/components/hpp/bulk-action-bar'
const BulkActionBar = dynamic(() => import('@/components/hpp/bulk-action-bar').then((m) => m.BulkActionBar), { ssr: false })
const AssignSheet = dynamic(() => import('@/components/hpp/bulk-action-bar').then((m) => m.AssignSheet), { ssr: false })
import dynamic from 'next/dynamic'
import { type GlobalTag } from '@/components/hpp/tag-badge'
const TagPicker = dynamic(() => import('@/components/hpp/tag-badge').then((m) => m.TagPicker), { ssr: false })
import type { StaffOption } from '@/components/hpp/followup-card'

interface ClientItem extends ClientRowData {
  company?: string | null
  source: string
  createdAt: string
  assignedToName?: string | null
  tags: { tag: string; color: string }[]
  _select?: never
}

type Item = Omit<ClientItem, '_select'>

export default function GestionClients() {
  const router = useRouter()
  const [items, setItems] = useState<Item[] | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [total, setTotal] = useState(0)
  const [search, setSearch] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')
  const [filters, setFilters] = useState<ClientFilters>({ status: null, assignedTo: null, tags: [], overdueOnly: false, dateRange: null, sort: 'activity' })
  const [showFilter, setShowFilter] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [staff, setStaff] = useState<StaffOption[]>([])
  const [globalTags, setGlobalTags] = useState<GlobalTag[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  // Multi-select
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [showAssign, setShowAssign] = useState(false)
  const [assignTarget, setAssignTarget] = useState<string | 'bulk' | null>(null)
  const [showTagPicker, setShowTagPicker] = useState(false)
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null)

  // Création
  const [form, setForm] = useState({ name: '', email: '', phone: '', company: '', address: '', initialNote: '' })
  const [creating, setCreating] = useState(false)

  // Long press
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [ctxMenu, setCtxMenu] = useState<Item | null>(null)

  // Hydration-safe : navigator.onLine lu uniquement après montage (pas au rendu SSR).
  const [isOffline, setIsOffline] = useState(false)
  useEffect(() => {
    const on = () => setIsOffline(false)
    const off = () => setIsOffline(true)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  // Debounce recherche 300ms
  useEffect(() => {
    const t = setTimeout(() => setSearchDebounced(search), 300)
    return () => clearTimeout(t)
  }, [search])

  const buildQuery = useCallback(
    (p: number) => {
      const sp = new URLSearchParams({ page: String(p), limit: '20', sort: filters.sort })
      if (searchDebounced) sp.set('search', searchDebounced)
      if (filters.status) sp.set('status', filters.status)
      if (filters.assignedTo) sp.set('assignedTo', filters.assignedTo)
      if (filters.tags.length > 0) sp.set('tags', filters.tags.join(','))
      if (filters.overdueOnly) sp.set('overdue', '1')
      if (filters.dateRange) sp.set('dateRange', filters.dateRange)
      return sp.toString()
    },
    [searchDebounced, filters],
  )

  const load = useCallback(
    async (p = 1, append = false) => {
      try {
        const d = await api<{ items: Item[]; total: number; hasMore: boolean }>(`/api/gestion/clients?${buildQuery(p)}`)
        setItems((prev) => (append && prev ? [...prev, ...d.items] : d.items))
        setHasMore(d.hasMore)
        setTotal(d.total)
        if (!append && d.items.length > 0) {
          import('@/lib/hpp-offline-cache').then((m) => m.cacheClientsList(d.items.slice(0, 20))).catch(() => {})
        }
      } catch {
        if (!append) {
          const { readClientsCache } = await import('@/lib/hpp-offline-cache')
          const cache = await readClientsCache()
          if (cache && cache.items.length > 0) {
            setItems(cache.items as Item[])
            toast.error('Hors ligne', { description: 'Affichage du cache (lecture seule)' })
          } else {
            setItems([])
          }
        }
      }
    },
    [buildQuery],
  )

  useEffect(() => {
    load(1)
  }, [load])

  useEffect(() => {
    api<{ items: StaffOption[] }>('/api/gestion/staff')
      .then((d) => setStaff(d.items))
      .catch(() => {})
    api<{ items: GlobalTag[] }>('/api/gestion/tags')
      .then((d) => setGlobalTags(d.items))
      .catch(() => {})
  }, [])

  async function refresh() {
    setRefreshing(true)
    await load(1)
    setRefreshing(false)
  }

  async function loadMore() {
    if (!hasMore || loadingMore) return
    setLoadingMore(true)
    setPage((p) => {
      const next = p + 1
      load(next, true)
      return next
    })
    setLoadingMore(false)
  }

  async function moderate(id: string, next: 'ACTIVE' | 'REJECTED') {
    try {
      await api(`/api/gestion/clients/${id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) })
      toast(next === 'ACTIVE' ? 'Client approuvé' : 'Demande refusée')
      load(1)
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    }
  }

  async function archiveOne(id: string) {
    try {
      await api(`/api/gestion/clients/${id}?reason=${encodeURIComponent('Archivé depuis la liste')}`, { method: 'DELETE' })
      toast('Client archivé')
      load(1)
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    }
  }

  async function assignOne(id: string, assigneeId: string | null) {
    try {
      await api('/api/gestion/clients/bulk/assign', { method: 'POST', body: JSON.stringify({ clientIds: [id], assigneeId }) })
      toast('Client assigné')
      load(1)
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    }
  }

  async function createClient() {
    if (form.name.trim().length < 2) return
    setCreating(true)
    try {
      const d = await api<{ id?: string; existingId?: string }>('/api/gestion/clients', {
        method: 'POST',
        body: JSON.stringify(form),
      })
      toast('Client créé')
      setShowCreate(false)
      setForm({ name: '', email: '', phone: '', company: '', address: '', initialNote: '' })
      if (d.id) router.push(`/gestion/clients/${d.id}`)
      else load(1)
    } catch (e) {
      const err = e as Error & { message: string }
      toast.error('Erreur', { description: err.message })
    } finally {
      setCreating(false)
    }
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function exportCsv() {
    if (bulkAction === 'export' && selected.size > 0) {
      try {
        const res = await fetch('/api/gestion/clients/bulk/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientIds: [...selected] }),
        })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Erreur export')
        const blob = await res.blob()
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = res.headers.get('Content-Disposition')?.match(/filename="(.+)"/)?.[1] ?? 'clients.csv'
        a.click()
        toast('Export CSV téléchargé')
      } catch (e) {
        toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
      }
    } else {
      window.location.href = `/api/gestion/clients/export?${buildQuery(1)}`
    }
    setBulkAction(null)
  }

  async function bulkArchive() {
    try {
      const reason = window.prompt('Raison de l\'archivage (obligatoire) :') ?? ''
      if (reason.trim().length < 3) return toast.error('Raison requise')
      const d = await api<{ applied: number }>('/api/gestion/clients/bulk/archive', { method: 'POST', body: JSON.stringify({ clientIds: [...selected], reason: reason.trim() }) })
      toast(`${d.applied} client(s) archivé(s)`)
      setSelected(new Set())
      setSelectMode(false)
      load(1)
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    }
    setBulkAction(null)
  }

  async function bulkAssign(assigneeId: string | null) {
    try {
      const d = await api<{ applied: number }>('/api/gestion/clients/bulk/assign', { method: 'POST', body: JSON.stringify({ clientIds: [...selected], assigneeId }) })
      toast(`${d.applied} client(s) assigné(s)`)
      setSelected(new Set())
      setSelectMode(false)
      load(1)
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    }
  }

  async function bulkAddTag(tag: string, color: string) {
    try {
      const d = await api<{ applied: number }>('/api/gestion/clients/bulk/tags/add', { method: 'POST', body: JSON.stringify({ clientIds: [...selected], tag, color }) })
      toast(`Tag ajouté à ${d.applied} client(s)`)
      setSelected(new Set())
      setSelectMode(false)
      setShowTagPicker(false)
      load(1)
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    }
  }

  async function removeClientTag(tag: string) {
    try {
      const d = await api<{ applied: number }>('/api/gestion/clients/bulk/tags/remove', { method: 'POST', body: JSON.stringify({ clientIds: [...selected], tag }) })
      toast(`Tag retiré de ${d.applied} client(s)`)
      setSelected(new Set())
      setSelectMode(false)
      setShowTagPicker(false)
      load(1)
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    }
  }

  function startLongPress(c: Item) {
    if (isOffline || selectMode) return
    longPress.current = setTimeout(() => setCtxMenu(c), 500)
  }
  function cancelLongPress() {
    if (longPress.current) clearTimeout(longPress.current)
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast('Copié')
    } catch {
      toast.error('Copie impossible')
    }
  }

  const activeFilterCount =
    (filters.status ? 1 : 0) + (filters.assignedTo ? 1 : 0) + filters.tags.length + (filters.overdueOnly ? 1 : 0) + (filters.dateRange ? 1 : 0)

  return (
    <div className="space-y-3">
      {/* Header recherche + actions */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher nom, email, phone, tag…"
            aria-label="Rechercher un client"
            className="w-full rounded-full border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm shadow-sm outline-none focus:border-[#0B5FFF]"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowFilter(true)}
          aria-label="Filtres"
          className="relative rounded-full bg-white p-2.5 shadow-sm"
        >
          <SlidersHorizontal className="h-4 w-4 text-slate-700" />
          {activeFilterCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#0B5FFF] text-[9px] font-bold text-white">
              {activeFilterCount}
            </span>
          )}
        </button>
        <button type="button" onClick={() => setShowMenu(true)} aria-label="Menu" className="rounded-full bg-white p-2.5 shadow-sm">
          <MoreVertical className="h-4 w-4 text-slate-700" />
        </button>
        <button type="button" onClick={() => setShowCreate(true)} aria-label="Nouveau client" className="rounded-full bg-[#0B5FFF] p-2.5 shadow-sm">
          <Plus className="h-4 w-4 text-white" />
        </button>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span data-hpp-clients-total>{total} client{total > 1 ? 's' : ''}</span>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setSelectMode((v) => !v); setSelected(new Set()) }} className="font-semibold text-[#0B5FFF]">
            {selectMode ? 'Quitter sélection' : 'Sélectionner'}
          </button>
          <Link href="/gestion/my-clients" className="font-semibold text-[#0B5FFF]">Mon portefeuille →</Link>
        </div>
      </div>

      {isOffline && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs font-semibold text-amber-900">
          Hors ligne — lecture seule, swipe et actions en masse désactivés.
        </div>
      )}

      <PullToRefresh onRefresh={refresh} disabled={isOffline}>
        {items === null ? (
          <SkeletonList rows={8} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Aucun client"
            description="Les clients apparaissent ici après conversion ou inscription. Créez-en un avec le bouton +."
          />
        ) : (
          <ul data-hpp-clients-list className="space-y-2.5">
            {items.map((c) => (
              <li key={c.id}>
                <SwipeableRow
                  disabled={isOffline || selectMode}
                  testId={`client-${c.id}`}
                  leftAction={c.status === 'PENDING' ? undefined : { label: 'Archiver', icon: <Archive className="h-4 w-4" />, bg: 'bg-red-500 text-white', onAction: () => archiveOne(c.id) }}
                  rightAction={{ label: 'Assigner', icon: <UserPlus className="h-4 w-4" />, bg: 'bg-[#0B5FFF] text-white', onAction: () => { setAssignTarget(c.id); setShowAssign(true) } }}
                >
                  <div
                    onContextMenu={(e) => {
                      e.preventDefault()
                      if (!isOffline && !selectMode) setCtxMenu(c)
                    }}
                    onTouchStart={() => startLongPress(c)}
                    onTouchEnd={cancelLongPress}
                    onTouchMove={cancelLongPress}
                    onClick={() => {
                      if (selectMode) toggleSelect(c.id)
                      else if (isOffline) toast('Lecture seule hors ligne')
                    }}
                    className={selectMode ? 'cursor-pointer' : ''}
                  >
                    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
                      <ClientRowLink c={{ ...c, selectable: selectMode, selected: selected.has(c.id), onToggleSelect: () => toggleSelect(c.id) }} />
                      {c.status === 'PENDING' && !selectMode && (
                        <div className="flex gap-2 border-t border-slate-100 px-3 py-2">
                          <button type="button" onClick={() => moderate(c.id, 'ACTIVE')} className="flex flex-1 items-center justify-center gap-1 rounded-full bg-green-600 py-1.5 text-xs font-bold text-white">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approuver
                          </button>
                          <button type="button" onClick={() => moderate(c.id, 'REJECTED')} className="flex flex-1 items-center justify-center gap-1 rounded-full border border-red-200 py-1.5 text-xs font-bold text-red-700">
                            <XCircle className="h-3.5 w-3.5" /> Rejeter
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </SwipeableRow>
              </li>
            ))}
          </ul>
        )}
        {hasMore && (
          <div className="pt-2 text-center">
            <button type="button" onClick={loadMore} disabled={loadingMore} className="rounded-full border border-slate-300 bg-white px-5 py-2 text-xs font-semibold text-slate-700">
              {loadingMore ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : 'Charger plus'}
            </button>
          </div>
        )}
      </PullToRefresh>

      <BulkActionBar
        selectedCount={selected.size}
        disabled={isOffline}
        onClear={() => { setSelected(new Set()); setSelectMode(false) }}
        onAction={(a) => setBulkAction(a)}
      />

      {/* Filtres */}
      <FilterSheet open={showFilter} onOpenChange={setShowFilter} filters={filters} onChange={setFilters} staff={staff} tags={globalTags} />

      {/* Menu 3 points */}
      <BottomSheet open={showMenu} onOpenChange={setShowMenu} title="Actions">
        <ul className="space-y-1.5 pb-2">
          <li><button type="button" onClick={() => { setShowMenu(false); setShowImport(true) }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><span className="text-[#0B5FFF]">⬆</span> Importer CSV</button></li>
          <li><button type="button" onClick={() => { setShowMenu(false); exportCsv() }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><Download className="h-4 w-4 text-[#0B5FFF]" /> Exporter CSV (vue filtrée)</button></li>
        </ul>
      </BottomSheet>

      {/* Création */}
      <BottomSheet open={showCreate} onOpenChange={setShowCreate} title="Nouveau client">
        <div className="space-y-2.5 pb-2">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom (requis)" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
          <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email (requis, unique)" type="email" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Téléphone (optionnel)" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
          <input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="Société (optionnel)" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
          <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Adresse (optionnel)" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
          <textarea value={form.initialNote} onChange={(e) => setForm({ ...form, initialNote: e.target.value.slice(0, 2000) })} rows={2} placeholder="Note initiale (optionnel)" className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]" />
          <button type="button" onClick={createClient} disabled={creating || form.name.trim().length < 2} className="w-full rounded-xl bg-[#0B5FFF] py-3 text-sm font-bold text-white disabled:opacity-60">
            {creating ? 'Création…' : 'Créer le client'}
          </button>
        </div>
      </BottomSheet>

      {/* Import CSV (lazy) */}
      <ClientsImportSheet
        open={showImport}
        onOpenChange={setShowImport}
        onImported={(imported, skipped) => {
          toast(`${imported} client(s) importé(s)`, { description: `${skipped} ignoré(s) (doublon)` })
          load(1)
        }}
        onError={(msg) => toast.error('Erreur', { description: msg })}
      />

      {/* Assigner (bulk ou ligne individuelle) */}
      <AssignSheet
        open={showAssign}
        onOpenChange={setShowAssign}
        staff={staff}
        onAssign={(id) => (assignTarget && assignTarget !== 'bulk' ? assignOne(assignTarget, id) : bulkAssign(id))}
      />

      {/* Tag picker bulk */}
      <TagPicker
        open={showTagPicker && bulkAction === 'tag'}
        onOpenChange={(v) => { setShowTagPicker(v); if (!v && bulkAction === 'tag') setBulkAction(null) }}
        existingTags={[]}
        globalTags={globalTags}
        onAdd={bulkAddTag}
        onRemove={removeClientTag}
      />

      {/* Actions bulk contextuelles */}
      <BulkActionsRouter
        action={bulkAction}
        onDone={() => setBulkAction(null)}
        onAssign={() => { setAssignTarget('bulk'); setShowAssign(true) }}
        onArchive={bulkArchive}
        onTag={() => setShowTagPicker(true)}
        onExport={exportCsv}
      />

      {/* Long press menu (lazy) */}
      {ctxMenu && (
        <ClientContextMenu client={ctxMenu} onClose={() => setCtxMenu(null)} onCopy={copy} />
      )}
    </div>
  )
}

/** Route les actions bulk vers les bons handlers (évite les sheets imbriqués). */
function BulkActionsRouter({
  action,
  onDone,
  onAssign,
  onArchive,
  onTag,
  onExport,
}: {
  action: BulkAction | null
  onDone: () => void
  onAssign: () => void
  onArchive: () => void
  onTag: () => void
  onExport: () => void
}) {
  useEffect(() => {
    if (action === 'assign') { onAssign(); onDone() }
    if (action === 'archive') { onArchive() }
    if (action === 'tag') { onTag() }
    if (action === 'export') { onExport() }
  }, [action, onAssign, onArchive, onTag, onExport, onDone])
  return null
}
