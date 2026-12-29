'use client'

/**
 * /gestion/clients/[id] — Fiche 360° 10 onglets (Phase 2 §3.2).
 * Timeline unifiée, Notes, Suivi, Demandes, Devis, Commandes, Expéditions,
 * Documents, Paiements, Réclamations + FAB, menu header, tags, fusion, archivage.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  Plus, MoreVertical, Archive, Users, ExternalLink, FileText, Package, CreditCard,
  AlertTriangle, Inbox, Copy, AlarmClock, Eye,
} from 'lucide-react'
import { toast } from 'sonner'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { StatusPill } from '@/components/hpp/status-pill'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { TabBar } from '@/components/hpp/tab-bar'
import { PullToRefresh } from '@/components/hpp/pull-to-refresh'
import { TimelineList } from '@/components/hpp/timeline-event'
import { NoteCard, type NoteData } from '@/components/hpp/note-card'
const NoteConfirmDelete = dynamic(() => import('@/components/hpp/note-card').then((m) => m.NoteConfirmDelete), { ssr: false })
const NoteEditor = dynamic(() => import('@/components/hpp/note-editor').then((m) => m.NoteEditor), { ssr: false })
import { TagBadge, type GlobalTag } from '@/components/hpp/tag-badge'
const TagPicker = dynamic(() => import('@/components/hpp/tag-badge').then((m) => m.TagPicker), { ssr: false })
import { FollowUpCard, type FollowUpData, type StaffOption } from '@/components/hpp/followup-card'
const FollowUpEditor = dynamic(() => import('@/components/hpp/followup-card').then((m) => m.FollowUpEditor), { ssr: false })
const MergeDialog = dynamic(() => import('@/components/hpp/merge-dialog').then((m) => m.MergeDialog), { ssr: false })
import { SwipeableRow } from '@/components/hpp/swipeable-row'

interface ClientDetail {
  id: string
  name: string
  email?: string | null
  phone?: string | null
  company?: string | null
  city?: string | null
  country?: string | null
  address?: string | null
  nif?: string | null
  rccm?: string | null
  cgvAcceptedAt?: string | null
  status: string
  source: string
  notes?: string | null
  createdAt: string
  assignedToUserId?: string | null
  assignee?: { id: string; name: string } | null
  tags: { id: string; tag: string; color: string }[]
  quotes: { id: string; number: string; status: string; total: number; currency: string; createdAt: string }[]
  orders: { id: string; number: string; status: string; total: number; currency: string; createdAt: string }[]
  shipments: { id: string; number: string; status: string; origin: string; destination: string; createdAt: string }[]
  documents: { id: string; title?: string; docType: string; mimeType: string; sizeBytes: number; createdAt: string }[]
  payments: { id: string; amount: number; currency: string; method: string; status: string; reference?: string; createdAt: string }[]
  claims: { id: string; reference: string; subject: string; status: string; createdAt: string }[]
  invoices: { id: string; number: string; status: string; total: number; currency: string; createdAt: string }[]
  quoteRequests: { id: string; reference: string; service: string; status: string; createdAt: string }[]
}

interface Counts {
  notes: number
  followUpsPending: number
  quoteRequests: number
  quotes: number
  orders: number
  shipments: number
  documents: number
  payments: number
  claims: number
}

const TABS = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'notes', label: 'Notes' },
  { id: 'suivi', label: 'Suivi' },
  { id: 'demandes', label: 'Demandes' },
  { id: 'devis', label: 'Devis' },
  { id: 'commandes', label: 'Commandes' },
  { id: 'expeditions', label: 'Expéditions' },
  { id: 'documents', label: 'Documents' },
  { id: 'paiements', label: 'Paiements' },
  { id: 'reclamations', label: 'Réclamations' },
]

export default function ClientDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const [c, setC] = useState<ClientDetail | null>(null)
  const [counts, setCounts] = useState<Counts | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [tab, setTab] = useState('timeline')
  const [showMenu, setShowMenu] = useState(false)
  const [showFAB, setShowFAB] = useState(false)
  const [showEdit, setShowEdit] = useState(false)
  const [showTags, setShowTags] = useState(false)
  const [globalTags, setGlobalTags] = useState<GlobalTag[]>([])
  const [showMerge, setShowMerge] = useState(false)
  const [showArchive, setShowArchive] = useState(false)
  const [archiveReason, setArchiveReason] = useState('')

  // Notes
  const [notes, setNotes] = useState<NoteData[] | null>(null)
  const [noteEditor, setNoteEditor] = useState<{ open: boolean; initial: { id?: string; type: string; content: string; pinned: boolean } }>({ open: false, initial: { type: 'NOTE', content: '', pinned: false } })
  const [noteDelete, setNoteDelete] = useState<NoteData | null>(null)

  // Suivi
  const [followups, setFollowups] = useState<FollowUpData[] | null>(null)
  const [staff, setStaff] = useState<StaffOption[]>([])
  const [fuEditor, setFuEditor] = useState<{ open: boolean; initial: { id?: string; title: string; description?: string | null; dueAt: string; assigneeId: string } } | null>(null)

  const [refreshing, setRefreshing] = useState(false)
  const [showTimelineNote, setShowTimelineNote] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    api<{ client: ClientDetail; counts: Counts }>(`/api/gestion/clients/${params.id}`)
      .then((d) => {
        setC(d.client)
        setCounts(d.counts)
      })
      .catch(() => setNotFound(true))
  }, [params.id])

  const loadNotes = useCallback(() => {
    api<{ items: NoteData[] }>(`/api/gestion/clients/${params.id}/notes?limit=50`)
      .then((d) => setNotes(d.items))
      .catch(() => setNotes([]))
  }, [params.id])

  const loadFollowups = useCallback(() => {
    api<{ items: FollowUpData[] }>(`/api/gestion/clients/${params.id}/followups`)
      .then((d) => setFollowups(d.items))
      .catch(() => setFollowups([]))
  }, [params.id])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (tab === 'notes') loadNotes()
    if (tab === 'suivi') loadFollowups()
  }, [tab, loadNotes, loadFollowups])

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
    try {
      const d = await api<{ client: ClientDetail; counts: Counts }>(`/api/gestion/clients/${params.id}`)
      setC(d.client)
      setCounts(d.counts)
    } catch {
      /* garde l'état */
    }
    if (tab === 'notes') await loadNotesAsync()
    if (tab === 'suivi') await loadFollowupsAsync()
    setRefreshing(false)
  }

  const loadNotesAsync = async () => {
    try {
      const d = await api<{ items: NoteData[] }>(`/api/gestion/clients/${params.id}/notes?limit=50`)
      setNotes(d.items)
    } catch {
      /* garde l'état */
    }
  }
  const loadFollowupsAsync = async () => {
    try {
      const d = await api<{ items: FollowUpData[] }>(`/api/gestion/clients/${params.id}/followups`)
      setFollowups(d.items)
    } catch {
      /* garde l'état */
    }
  }

  // Swipe horizontal entre onglets
  function swipeTo(dir: 1 | -1) {
    const idx = TABS.findIndex((t) => t.id === tab)
    const next = Math.min(Math.max(idx + dir, 0), TABS.length - 1)
    if (next !== idx) setTab(TABS[next].id)
  }

  async function saveNote(data: { type: string; content: string; pinned: boolean }) {
    if (noteEditor.initial.id) {
      await api(`/api/gestion/notes/${noteEditor.initial.id}`, { method: 'PATCH', body: JSON.stringify(data) })
      toast('Note modifiée')
    } else {
      await api(`/api/gestion/clients/${params.id}/notes`, { method: 'POST', body: JSON.stringify(data) })
      toast('Note créée')
    }
    loadNotes()
    load()
  }

  async function togglePin(n: NoteData) {
    await api(`/api/gestion/notes/${n.id}`, { method: 'PATCH', body: JSON.stringify({ pinned: !n.pinned }) })
    loadNotes()
  }

  async function deleteNote() {
    if (!noteDelete) return
    await api(`/api/gestion/notes/${noteDelete.id}`, { method: 'DELETE' })
    toast('Note supprimée')
    setNoteDelete(null)
    loadNotes()
    load()
  }

  async function completeFu(f: FollowUpData) {
    await api(`/api/gestion/followups/${f.id}/complete`, { method: 'PATCH' })
    toast('Tâche marquée faite')
    loadFollowups()
    load()
  }

  async function cancelFu(f: FollowUpData) {
    await api(`/api/gestion/followups/${f.id}`, { method: 'DELETE' })
    toast('Tâche annulée')
    loadFollowups()
    load()
  }

  async function saveFu(data: { title: string; description: string; dueAt: string; assigneeId: string }) {
    if (fuEditor?.initial.id) {
      await api(`/api/gestion/followups/${fuEditor.initial.id}`, { method: 'PATCH', body: JSON.stringify(data) })
      toast('Tâche modifiée')
    } else {
      await api(`/api/gestion/clients/${params.id}/followups`, { method: 'POST', body: JSON.stringify(data) })
      toast('Tâche créée')
    }
    loadFollowups()
    load()
  }

  async function addTag(tag: string, color: string) {
    await api(`/api/gestion/clients/${params.id}/tags`, { method: 'POST', body: JSON.stringify({ tag, color }) })
    toast('Tag ajouté')
    load()
  }

  async function removeTag(tag: string) {
    const hit = c?.tags.find((t) => t.tag === tag)
    if (!hit) return
    await api(`/api/gestion/clients/${params.id}/tags/${hit.id}`, { method: 'DELETE' })
    toast('Tag retiré')
    load()
  }

  async function archiveClient() {
    if (archiveReason.trim().length < 3) return toast.error('Raison requise')
    try {
      await api(`/api/gestion/clients/${params.id}?reason=${encodeURIComponent(archiveReason.trim())}`, { method: 'DELETE' })
      toast('Client archivé')
      router.push('/gestion/clients')
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    }
  }

  async function saveD7(fields: Partial<ClientDetail>) {
    await api(`/api/gestion/clients/${params.id}`, { method: 'PATCH', body: JSON.stringify(fields) })
    toast('Fiche mise à jour')
    setShowEdit(false)
    load()
  }

  if (notFound) return <p className="rounded-xl bg-red-50 p-4 text-sm text-red-700">Client introuvable.</p>
  if (!c || !counts)
    return (
      <div className="pt-4">
        <SkeletonList rows={5} />
      </div>
    )

  const incomplete = !c.nif || !c.rccm || !c.address || !c.cgvAcceptedAt

  return (
    <div
      className="space-y-3"
      onTouchStart={(e) => {
        const t = e.touches[0]
        scroller.current = { x: t.clientX, y: t.clientY, onTabArea: false, el: e.target as HTMLElement } as never
      }}
      onTouchEnd={(e) => {
        const s = scroller.current as { x?: number; y?: number } | null
        if (!s) return
        const dx = e.changedTouches[0].clientX - (s.x ?? 0)
        if (Math.abs(dx) > 90) swipeTo(dx > 0 ? -1 : 1)
        scroller.current = null
      }}
    >
      {/* Header fiche */}
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-hpp-client-fiche>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-lg font-bold text-slate-900">{c.name}</h1>
              <StatusPill status={c.status} />
            </div>
            <p className="truncate text-sm text-slate-600">{c.email}{c.email && c.phone ? ' · ' : ''}{c.phone}</p>
            {c.company && <p className="text-sm text-slate-500">{c.company}</p>}
          </div>
          <button type="button" onClick={() => setShowMenu(true)} aria-label="Menu fiche" className="rounded-full p-2 text-slate-500 hover:bg-slate-100">
            <MoreVertical className="h-5 w-5" />
          </button>
        </div>
        {/* Tags */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {c.tags.map((t) => (
            <TagBadge key={t.id} tag={{ tag: t.tag, color: t.color }} onRemove={() => removeTag(t.tag)} />
          ))}
          <button type="button" onClick={() => setShowTags(true)} aria-label="Ajouter un tag" className="rounded-full border border-dashed border-slate-300 p-1 text-slate-500">
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Source {c.source} · client depuis {fmtDate(c.createdAt)}
          {c.assignee ? ` · référent : ${c.assignee.name}` : ''}
        </p>
        {c.notes && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">{c.notes}</p>}
      </header>

      {/* Bandeau fiche incomplète (D7) */}
      {incomplete && (
        <button
          type="button"
          onClick={() => setShowEdit(true)}
          className="w-full rounded-2xl border border-amber-200 bg-amber-50 p-3 text-left text-sm font-semibold text-amber-900"
        >
          Fiche incomplète — compléter NIF / RCCM / adresse / CGV →
        </button>
      )}

      {/* Tabs */}
      <TabBar tabs={TABS.map((t) => ({ ...t, badge: t.id === 'notes' ? counts.notes : t.id === 'suivi' ? counts.followUpsPending : undefined }))} active={tab} onChange={setTab} />

      <PullToRefresh onRefresh={refresh}>
        <div className="pt-2">
          {tab === 'timeline' && <TimelineTab clientId={params.id} onAddNote={() => setShowTimelineNote(true)} />}
          {tab === 'notes' && (
            <NotesTab
              notes={notes}
              onAdd={() => setNoteEditor({ open: true, initial: { type: 'NOTE', content: '', pinned: false } })}
              onEdit={(n) => setNoteEditor({ open: true, initial: { id: n.id, type: n.type, content: n.content, pinned: n.pinned } })}
              onTogglePin={togglePin}
              onDelete={setNoteDelete}
            />
          )}
          {tab === 'suivi' && (
            <FollowUpsTab
              followups={followups}
              onAdd={() => setFuEditor({ open: true, initial: { title: '', dueAt: new Date().toISOString().slice(0, 16), assigneeId: staff[0]?.id ?? '' } })}
              onEdit={(f) => setFuEditor({ open: true, initial: { id: f.id, title: f.title, description: f.description, dueAt: f.dueAt, assigneeId: f.assignee?.id ?? staff[0]?.id ?? '' } })}
              onComplete={completeFu}
              onCancel={cancelFu}
            />
          )}
          {tab === 'demandes' && <SimpleListTab empty="Aucune demande" rows={c.quoteRequests.map((r) => ({ id: r.id, primary: r.reference, secondary: `${r.service} · ${fmtDate(r.createdAt)}`, status: r.status, kind: 'QuoteRequest' }))} />}
          {tab === 'devis' && <SimpleListTab empty="Aucun devis" rows={c.quotes.map((q) => ({ id: q.id, primary: q.number, secondary: `${fmtMoney(q.total, q.currency)} · ${fmtDate(q.createdAt)}`, status: q.status, kind: 'Quote' }))} />}
          {tab === 'commandes' && <SimpleListTab empty="Aucune commande" rows={c.orders.map((o) => ({ id: o.id, primary: o.number, secondary: `${fmtMoney(o.total, o.currency)} · ${fmtDate(o.createdAt)}`, status: o.status, kind: 'Order' }))} />}
          {tab === 'expeditions' && <SimpleListTab empty="Aucune expédition" rows={c.shipments.map((s) => ({ id: s.id, primary: s.number, secondary: `${s.origin} → ${s.destination}`, status: s.status, kind: 'Shipment' }))} />}
          {tab === 'documents' && <SimpleListTab empty="Aucun document" rows={c.documents.map((d) => ({ id: d.id, primary: d.title ?? d.docType, secondary: `${(d.sizeBytes / 1024).toFixed(0)} Ko · ${fmtDate(d.createdAt)}`, status: d.docType, kind: 'Document' }))} />}
          {tab === 'paiements' && <SimpleListTab empty="Aucun paiement" rows={c.payments.map((p) => ({ id: p.id, primary: fmtMoney(p.amount, p.currency), secondary: `${p.method} · ${fmtDate(p.createdAt)}`, status: p.status, kind: 'Payment' }))} />}
          {tab === 'reclamations' && <SimpleListTab empty="Aucune réclamation" rows={c.claims.map((cl) => ({ id: cl.id, primary: cl.reference, secondary: `${cl.subject} · ${fmtDate(cl.createdAt)}`, status: cl.status, kind: 'Claim' }))} />}
        </div>
      </PullToRefresh>

      {/* FAB */}
      <button
        type="button"
        onClick={() => setShowFAB(true)}
        aria-label="Ajouter une note ou une tâche"
        className="fixed bottom-[calc(env(safe-area-inset-bottom)+72px)] right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#0B5FFF] text-white shadow-xl active:scale-95"
      >
        <Plus className="h-6 w-6" />
      </button>

      {/* FAB sheet */}
      <BottomSheet open={showFAB} onOpenChange={setShowFAB} title="Ajouter">
        <ul className="space-y-1.5 pb-2">
          <li><button type="button" onClick={() => { setShowFAB(false); setShowTimelineNote(true) }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><FileText className="h-4 w-4 text-[#0B5FFF]" /> Nouvelle note</button></li>
          <li><button type="button" onClick={() => { setShowFAB(false); setFuEditor({ open: true, initial: { title: '', dueAt: new Date().toISOString().slice(0, 16), assigneeId: staff[0]?.id ?? '' } }) }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><AlarmClock className="h-4 w-4 text-[#0B5FFF]" /> Nouvelle tâche</button></li>
          <li><button type="button" onClick={() => { setShowFAB(false); toast('Phase 3', { description: 'Le module devis arrive en Phase 3.' }) }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold text-slate-500"><CreditCard className="h-4 w-4" /> Nouveau devis (Phase 3)</button></li>
          <li><button type="button" onClick={() => { setShowFAB(false); toast('Phase 4', { description: 'Le module expéditions arrive en Phase 4.' }) }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold text-slate-500"><Package className="h-4 w-4" /> Nouvelle expédition (Phase 4)</button></li>
        </ul>
      </BottomSheet>

      {/* Menu 3 dots */}
      <BottomSheet open={showMenu} onOpenChange={setShowMenu} title="Actions fiche">
        <ul className="space-y-1.5 pb-2">
          <li><button type="button" onClick={() => { setShowMenu(false); setShowEdit(true) }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><FileText className="h-4 w-4" /> Modifier</button></li>
          <li><Link href={`/gestion/clients/${c.id}/preview`} onClick={() => setShowMenu(false)} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><Eye className="h-4 w-4" /> Aperçu portail</Link></li>
          <li><button type="button" onClick={() => { setShowMenu(false); setShowMerge(true) }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><Users className="h-4 w-4" /> Fusionner</button></li>
          <li><button type="button" onClick={() => { setShowMenu(false); setShowArchive(true) }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold text-red-700"><Archive className="h-4 w-4" /> Archiver</button></li>
          {c.email && (
            <li><button type="button" onClick={async () => { await navigator.clipboard.writeText(c.email!); toast('Email copié'); setShowMenu(false) }} className="flex w-full items-center gap-2 rounded-xl border border-slate-200 p-3 text-sm font-semibold"><Copy className="h-4 w-4" /> Copier email</button></li>
          )}
        </ul>
      </BottomSheet>

      {/* Édition D7 */}
      <EditClientSheet open={showEdit} onOpenChange={setShowEdit} client={c} onSave={saveD7} />

      {/* Tags */}
      <TagPicker open={showTags} onOpenChange={setShowTags} existingTags={c.tags.map((t) => ({ tag: t.tag, color: t.color }))} globalTags={globalTags} onAdd={addTag} onRemove={removeTag} />

      {/* Fusion */}
      <MergeDialog open={showMerge} onOpenChange={setShowMerge} currentClient={{ id: c.id, name: c.name, email: c.email, phone: c.phone, nif: c.nif, rccm: c.rccm }} onMerged={() => { load(); router.push('/gestion/clients') }} />

      {/* Archivage */}
      <BottomSheet open={showArchive} onOpenChange={setShowArchive} title="Archiver ce client ?">
        <div className="space-y-3 pb-2">
          <p className="text-sm text-slate-600">Le client sera archivé (soft delete) — il disparaît de la liste par défaut mais reste traçable.</p>
          <textarea value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} rows={2} placeholder="Raison (obligatoire)" className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]" />
          <button type="button" onClick={archiveClient} disabled={archiveReason.trim().length < 3} className="w-full rounded-xl bg-red-600 py-3 text-sm font-bold text-white disabled:opacity-50">
            Archiver
          </button>
        </div>
      </BottomSheet>

      {/* Note editor */}
      <NoteEditor
        open={noteEditor.open || showTimelineNote}
        onOpenChange={(v) => { setNoteEditor((s) => ({ ...s, open: v })); setShowTimelineNote(v) }}
        initial={showTimelineNote ? { type: 'NOTE', content: '', pinned: false } : noteEditor.initial}
        onSave={saveNote}
      />
      <NoteConfirmDelete open={noteDelete !== null} onOpenChange={(v) => { if (!v) setNoteDelete(null) }} onConfirm={deleteNote} />

      {/* FollowUp editor */}
      {fuEditor && (
        <FollowUpEditor open={fuEditor.open} onOpenChange={(v) => setFuEditor((s) => (s ? { ...s, open: v } : s))} initial={fuEditor.initial} staff={staff} onSave={saveFu} />
      )}
    </div>
  )
}

/* ---------- Tabs ---------- */

function TimelineTab({ clientId, onAddNote }: { clientId: string; onAddNote: () => void }) {
  const [events, setEvents] = useState<Parameters<typeof TimelineList>[0]['events'] | null>(null)
  useEffect(() => {
    api<{ items: Parameters<typeof TimelineList>[0]['events'] }>(`/api/gestion/clients/${clientId}/timeline?limit=30`)
      .then((d) => setEvents(d.items))
      .catch(() => setEvents([]))
  }, [clientId])
  if (events === null) return <SkeletonList rows={6} />
  if (events.length === 0) return <EmptyState icon={Inbox} title="Timeline vide" description="Les événements du client apparaissent ici." />
  return (
    <div>
      <TimelineList events={events} />
      <button type="button" onClick={onAddNote} className="mt-2 w-full rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-700">
        + Ajouter une note à la timeline
      </button>
    </div>
  )
}

function NotesTab({
  notes, onAdd, onEdit, onTogglePin, onDelete,
}: {
  notes: NoteData[] | null
  onAdd: () => void
  onEdit: (n: NoteData) => void
  onTogglePin: (n: NoteData) => void
  onDelete: (n: NoteData) => void
}) {
  if (notes === null) return <SkeletonList rows={4} />
  return (
    <div className="space-y-2.5">
      <button type="button" onClick={onAdd} className="w-full rounded-xl bg-[#0B5FFF] py-2.5 text-sm font-bold text-white sticky top-12 z-10">
        + Nouvelle note
      </button>
      {notes.length === 0 ? (
        <EmptyState icon={FileText} title="Aucune note" description="Ajoutez une note interne pour ce client." />
      ) : (
        notes.map((n) => <NoteCard key={n.id} n={n} onEdit={() => onEdit(n)} onTogglePin={() => onTogglePin(n)} onDelete={() => onDelete(n)} />)
      )}
    </div>
  )
}

function FollowUpsTab({
  followups, onAdd, onEdit, onComplete, onCancel,
}: {
  followups: FollowUpData[] | null
  onAdd: () => void
  onEdit: (f: FollowUpData) => void
  onComplete: (f: FollowUpData) => void
  onCancel: (f: FollowUpData) => void
}) {
  if (followups === null) return <SkeletonList rows={4} />
  return (
    <div className="space-y-2.5">
      <button type="button" onClick={onAdd} className="w-full rounded-xl bg-[#0B5FFF] py-2.5 text-sm font-bold text-white sticky top-12 z-10">
        + Nouvelle tâche
      </button>
      {followups.length === 0 ? (
        <EmptyState icon={AlarmClock} title="Aucune tâche" description="Créez un rappel pour suivre ce client." />
      ) : (
        followups.map((f) => (
          <SwipeableRow
            key={f.id}
            leftAction={f.status === 'PENDING' ? { label: 'Annuler', icon: <AlertTriangle className="h-4 w-4" />, bg: 'bg-red-500 text-white', onAction: () => onCancel(f) } : undefined}
            rightAction={f.status === 'PENDING' ? { label: 'Fait', icon: <Inbox className="h-4 w-4" />, bg: 'bg-green-600 text-white', onAction: () => onComplete(f) } : undefined}
            disabled={f.status !== 'PENDING'}
          >
            <FollowUpCard t={f} onToggleDone={() => onComplete(f)} onEdit={() => onEdit(f)} onCancel={() => onCancel(f)} />
          </SwipeableRow>
        ))
      )}
    </div>
  )
}

function SimpleListTab({ rows, empty }: { rows: { id: string; primary: string; secondary: string; status: string; kind: string }[]; empty: string }) {
  if (rows.length === 0) return <EmptyState icon={Package} title={empty} description="Rien à afficher pour le moment." />
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{r.primary}</p>
            <p className="truncate text-xs text-slate-500">{r.secondary}</p>
          </div>
          <StatusPill status={r.status} className="scale-90 shrink-0" />
        </li>
      ))}
    </ul>
  )
}

function EditClientSheet({
  open, onOpenChange, client, onSave,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  client: ClientDetail
  onSave: (fields: Partial<ClientDetail>) => Promise<void>
}) {
  const [form, setForm] = useState({
    name: client.name, email: client.email ?? '', phone: client.phone ?? '', address: client.address ?? '',
    nif: client.nif ?? '', rccm: client.rccm ?? '', cgv: !!client.cgvAcceptedAt,
  })
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setForm({
        name: client.name, email: client.email ?? '', phone: client.phone ?? '', address: client.address ?? '',
        nif: client.nif ?? '', rccm: client.rccm ?? '', cgv: !!client.cgvAcceptedAt,
      })
    }
  }, [open, client])
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Modifier la fiche">
      <div className="space-y-2.5 pb-2">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
        <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
        <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Téléphone" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
        <textarea value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} rows={2} placeholder="Adresse" className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]" />
        <input value={form.nif} onChange={(e) => setForm({ ...form, nif: e.target.value })} placeholder="NIF" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
        <input value={form.rccm} onChange={(e) => setForm({ ...form, rccm: e.target.value })} placeholder="RCCM" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]" />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={form.cgv} onChange={(e) => setForm({ ...form, cgv: e.target.checked })} className="h-4 w-4 rounded border-slate-300" />
          CGV acceptées
        </label>
        <button
          type="button"
          onClick={async () => {
            setSaving(true)
            try {
              await onSave({
                name: form.name, email: form.email, phone: form.phone, address: form.address,
                nif: form.nif, rccm: form.rccm, ...(form.cgv && !client.cgvAcceptedAt ? { cgvAcceptedAt: new Date().toISOString() } as never : {}),
              })
            } finally {
              setSaving(false)
            }
          }}
          disabled={saving || form.name.trim().length < 2}
          className="w-full rounded-xl bg-[#0B5FFF] py-3 text-sm font-bold text-white disabled:opacity-60"
        >
          {saving ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
    </BottomSheet>
  )
}
