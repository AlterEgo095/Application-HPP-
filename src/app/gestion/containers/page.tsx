'use client'

/**
 * Phase 8B-2 — /gestion/containers — conteneurs + groupages dépôtage.
 * Onglets : Conteneurs (création ISO 6346, transitions linéaires) · Groupes
 * (référence GRP, gestion membres : ajout colis, toggle visibilité connexion,
 * soft-remove, transitions 6 statuts). Lecture tout staff · écriture
 * ADMIN + OPERATIONS (D-P8B-7 — sonde RBAC silencieuse, pattern 8E).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Loader2, Plus, Container as ContainerIcon, Layers, Search, Eye, EyeOff, UserMinus, ArrowRight } from 'lucide-react'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { api, fmtDate } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { BottomSheet } from '@/components/hpp/bottom-sheet'

// ---------- Types API ----------

interface ContainerRow {
  id: string
  number: string
  seal: string | null
  size: string
  carrier: string | null
  vessel: string | null
  originPort: string | null
  destPort: string | null
  etdAt: string | null
  etaAt: string | null
  status: string
  notes: string | null
  createdAt: string
  _count?: { groups: number }
}

interface GroupRow {
  id: string
  reference: string
  name: string
  type: string
  status: string
  closedAt: string | null
  archivedAt: string | null
  notes: string | null
  createdAt: string
  container?: { id: string; number: string; size: string; carrier: string | null; etdAt: string | null; etaAt: string | null; status: string } | null
  _count?: { members: number }
}

interface MemberRow {
  id: string
  shipmentId: string
  clientVisible: boolean
  addedAt: string
  shipment: { id: string; number: string; trackingId: string; status: string; mode: string; destination: string; client: { id: string; name: string } }
}

interface GroupDetail extends GroupRow {
  container: ContainerRow | null
  members: MemberRow[]
}

const CONTAINER_STATUSES = ['PLANNED', 'IN_TRANSIT', 'ARRIVED', 'CLOSED'] as const
const GROUP_STATUSES = ['PLANNED', 'LOADING', 'DEPARTED', 'ARRIVED', 'UNSTUFFING', 'CLOSED'] as const
const GROUP_TRANSITIONS: Record<string, string> = {
  PLANNED: 'LOADING',
  LOADING: 'DEPARTED',
  DEPARTED: 'ARRIVED',
  ARRIVED: 'UNSTUFFING',
  UNSTUFFING: 'CLOSED',
}
const CONTAINER_TRANSITIONS: Record<string, string> = {
  PLANNED: 'IN_TRANSIT',
  IN_TRANSIT: 'ARRIVED',
  ARRIVED: 'CLOSED',
}

const STATUS_COLORS: Record<string, string> = {
  PLANNED: 'bg-slate-100 text-slate-700',
  LOADING: 'bg-amber-100 text-amber-800',
  DEPARTED: 'bg-blue-50 text-blue-700',
  IN_TRANSIT: 'bg-blue-50 text-blue-700',
  ARRIVED: 'bg-emerald-50 text-emerald-700',
  UNSTUFFING: 'bg-orange-100 text-orange-800',
  CLOSED: 'bg-slate-200 text-slate-600',
}

function StatusPill({ status }: { status: string }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_COLORS[status] ?? 'bg-slate-100 text-slate-600'}`} data-testid={`status-${status.toLowerCase()}`}>
      {status.replace('_', ' ')}
    </span>
  )
}

export default function ContainersPage() {
  const [tab, setTab] = useState<'containers' | 'groups'>('groups')
  const [containers, setContainers] = useState<ContainerRow[] | null>(null)
  const [groups, setGroups] = useState<GroupRow[] | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [canWrite, setCanWrite] = useState(false)
  const [search, setSearch] = useState('')
  const [searchDebounced, setSearchDebounced] = useState('')

  // sheets
  const [containerSheet, setContainerSheet] = useState(false)
  const [groupSheet, setGroupSheet] = useState(false)
  const [detailGroup, setDetailGroup] = useState<GroupDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [addMemberShipment, setAddMemberShipment] = useState('')
  const [addMemberVisible, setAddMemberVisible] = useState(true)
  const [shipmentResults, setShipmentResults] = useState<{ id: string; number: string; clientName: string; status: string }[] | null>(null)
  const [busy, setBusy] = useState(false)

  const [cForm, setCForm] = useState({ number: '', seal: '', size: '40HC', carrier: '', vessel: '', originPort: '', destPort: '', etdAt: '', etaAt: '', notes: '' })
  const [gForm, setGForm] = useState({ name: '', type: 'GROUPAGE', containerId: '', notes: '' })

  const load = useCallback(async () => {
    try {
      const [c, gr] = await Promise.all([
        api<{ items: ContainerRow[] }>(`/api/gestion/containers${searchDebounced ? `?q=${encodeURIComponent(searchDebounced)}` : ''}`),
        api<{ items: GroupRow[] }>(`/api/gestion/container-groups?includeArchived=${showArchived ? '1' : '0'}${searchDebounced ? `&q=${encodeURIComponent(searchDebounced)}` : ''}`),
      ])
      setContainers(c.items)
      setGroups(gr.items)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Chargement impossible')
      setContainers([])
      setGroups([])
    }
  }, [searchDebounced, showArchived])

  useEffect(() => {
    const t = setTimeout(() => setSearchDebounced(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    // Pattern rule-safe : setState uniquement dans les callbacks async
    let cancelled = false
    api<{ items: ContainerRow[] }>('/api/gestion/containers')
      .then((d) => {
        if (!cancelled) setContainers(d.items)
      })
      .catch(() => {
        if (!cancelled) setContainers([])
      })
    api<{ items: GroupRow[] }>('/api/gestion/container-groups')
      .then((d) => {
        if (!cancelled) setGroups(d.items)
      })
      .catch(() => {
        if (!cancelled) setGroups([])
      })
    // Sonde RBAC 0-side-effect (pattern 8E/8F amélioré) : POST payload INVALIDE —
    // la route contrôle le RBAC AVANT la validation → 400 = droits OK,
    // 403 = lecture seule. Aucune création en base.
    fetch('/api/gestion/containers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ number: 'INVALID-PROBE' }) })
      .then((r) => {
        if (!cancelled) setCanWrite(r.status === 400)
      })
      .catch(() => {
        if (!cancelled) setCanWrite(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const filteredGroups = useMemo(
    () => (groups ?? []).filter((g) => (showArchived ? true : !g.archivedAt)),
    [groups, showArchived],
  )

  async function createContainer() {
    if (!cForm.number.trim()) {
      toast.error('Numéro conteneur requis')
      return
    }
    setBusy(true)
    try {
      await api('/api/gestion/containers', { method: 'POST', body: JSON.stringify(cForm) })
      toast.success('Conteneur créé')
      setContainerSheet(false)
      setCForm({ number: '', seal: '', size: '40HC', carrier: '', vessel: '', originPort: '', destPort: '', etdAt: '', etaAt: '', notes: '' })
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Création impossible')
    } finally {
      setBusy(false)
    }
  }

  async function createGroup() {
    if (!gForm.name.trim()) {
      toast.error('Nom du groupage requis')
      return
    }
    setBusy(true)
    try {
      await api('/api/gestion/container-groups', { method: 'POST', body: JSON.stringify({ ...gForm, containerId: gForm.containerId || null }) })
      toast.success('Groupage créé')
      setGroupSheet(false)
      setGForm({ name: '', type: 'GROUPAGE', containerId: '', notes: '' })
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Création impossible')
    } finally {
      setBusy(false)
    }
  }

  async function openGroupDetail(id: string) {
    setDetailLoading(true)
    try {
      const d = await api<{ group: GroupDetail }>(`/api/gestion/container-groups/${id}`)
      setDetailGroup(d.group)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Détail impossible')
    } finally {
      setDetailLoading(false)
    }
  }

  async function transitionGroup(id: string, to: string) {
    setBusy(true)
    try {
      await api(`/api/gestion/container-groups/${id}`, { method: 'PATCH', body: JSON.stringify({ status: to }) })
      toast.success(`Groupage → ${to}`)
      await load()
      if (detailGroup?.id === id) await openGroupDetail(id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Transition impossible')
    } finally {
      setBusy(false)
    }
  }

  async function transitionContainer(id: string, to: string) {
    setBusy(true)
    try {
      await api(`/api/gestion/containers/${id}`, { method: 'PATCH', body: JSON.stringify({ status: to }) })
      toast.success(`Conteneur → ${to}`)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Transition impossible')
    } finally {
      setBusy(false)
    }
  }

  // recherche colis pour ajout membre
  useEffect(() => {
    if (!detailGroup || detailGroup.status === 'CLOSED') return
    const t = setTimeout(async () => {
      try {
        const d = await api<{ items: { id: string; number: string; status: string; client: { name: string } }[] }>(
          `/api/gestion/shipments?limit=8&search=${encodeURIComponent(addMemberShipment || '')}`,
        )
        setShipmentResults(d.items.map((s) => ({ id: s.id, number: s.number, status: s.status, clientName: s.client?.name ?? '' })))
      } catch {
        setShipmentResults([])
      }
    }, 300)
    return () => clearTimeout(t)
  }, [addMemberShipment, detailGroup])

  async function addMember(shipmentId: string) {
    if (!detailGroup) return
    setBusy(true)
    try {
      await api(`/api/gestion/container-groups/${detailGroup.id}/members`, { method: 'POST', body: JSON.stringify({ shipmentId, clientVisible: addMemberVisible }) })
      toast.success('Colis ajouté au groupage')
      setAddMemberShipment('')
      await openGroupDetail(detailGroup.id)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Ajout impossible')
    } finally {
      setBusy(false)
    }
  }

  async function toggleVisibility(member: MemberRow) {
    if (!detailGroup) return
    setBusy(true)
    try {
      await api(`/api/gestion/container-groups/${detailGroup.id}/members/${member.id}`, { method: 'PATCH', body: JSON.stringify({ clientVisible: !member.clientVisible }) })
      toast.success(member.clientVisible ? 'Masqué du portail client' : 'Visible portail client')
      await openGroupDetail(detailGroup.id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Modification impossible')
    } finally {
      setBusy(false)
    }
  }

  async function removeMember(member: MemberRow) {
    if (!detailGroup) return
    if (!window.confirm(`Retirer le colis ${member.shipment.number} du groupage ? (soft — ré-ajout possible)`)) return
    setBusy(true)
    try {
      await api(`/api/gestion/container-groups/${detailGroup.id}/members/${member.id}`, { method: 'PATCH', body: JSON.stringify({ remove: true }) })
      toast.success('Colis retiré (soft)')
      await openGroupDetail(detailGroup.id)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Retrait impossible')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <AppHeader title="Conteneurs & Groupages" backHref="/gestion/more" />
      <main className="mx-auto max-w-lg space-y-3 px-4 pt-4">
        {/* Onglets */}
        <div className="flex gap-1.5" role="tablist" aria-label="Conteneurs ou groupages">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'groups'}
            onClick={() => setTab('groups')}
            data-testid="tab-groups"
            className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors ${tab === 'groups' ? 'bg-[#0B5FFF] text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200'}`}
          >
            <Layers className="h-4 w-4" /> Groupages
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'containers'}
            onClick={() => setTab('containers')}
            data-testid="tab-containers"
            className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors ${tab === 'containers' ? 'bg-[#0B5FFF] text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200'}`}
          >
            <ContainerIcon className="h-4 w-4" /> Conteneurs
          </button>
        </div>

        {/* Recherche + actions */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tab === 'groups' ? 'Référence ou nom…' : 'Numéro, transporteur…'} className="min-h-11 rounded-xl pl-9" />
          </div>
          {canWrite && tab === 'groups' && (
            <Button onClick={() => setGroupSheet(true)} className="min-h-11 rounded-xl" data-testid="btn-create-group">
              <Plus className="h-4 w-4" /> Groupage
            </Button>
          )}
          {canWrite && tab === 'containers' && (
            <Button onClick={() => setContainerSheet(true)} className="min-h-11 rounded-xl" data-testid="btn-create-container">
              <Plus className="h-4 w-4" /> Conteneur
            </Button>
          )}
        </div>

        {tab === 'groups' && (
          <button type="button" onClick={() => setShowArchived((v) => !v)} className="text-xs font-bold text-slate-500 underline" data-testid="toggle-archived">
            {showArchived ? 'Masquer les archivés' : 'Afficher les archivés'}
          </button>
        )}

        {/* Liste groupes */}
        {tab === 'groups' &&
          (groups === null ? (
            <SkeletonList rows={3} />
          ) : filteredGroups.length === 0 ? (
            <EmptyState icon={Layers} title="Aucun groupage" description={canWrite ? 'Créez le premier groupage de dépôtage.' : 'Contactez OPERATIONS ou un ADMIN.'} />
          ) : (
            <ul className="space-y-2">
              {filteredGroups.map((g) => (
                <li key={g.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid={`group-card-${g.reference}`}>
                  <button type="button" onClick={() => void openGroupDetail(g.id)} className="w-full text-left">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 font-mono text-sm font-bold text-slate-900">
                          {g.reference}
                          <StatusPill status={g.status} />
                          {g.archivedAt && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-bold text-slate-600">ARCHIVÉ</span>}
                        </p>
                        <p className="truncate text-sm font-semibold text-slate-700">{g.name}</p>
                        <p className="text-[11px] text-slate-400">
                          {g.container ? `Conteneur ${g.container.number} (${g.container.size})` : 'Sans conteneur'} · {g._count?.members ?? 0} colis · {g.type}
                        </p>
                        {g.container?.etaAt && <p className="text-[11px] text-slate-400">ETA : {fmtDate(g.container.etaAt)}</p>}
                      </div>
                      <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-300" />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ))}

        {/* Liste conteneurs */}
        {tab === 'containers' &&
          (containers === null ? (
            <SkeletonList rows={3} />
          ) : containers.length === 0 ? (
            <EmptyState icon={ContainerIcon} title="Aucun conteneur" description={canWrite ? 'Créez le premier conteneur.' : 'Contactez OPERATIONS ou un ADMIN.'} />
          ) : (
            <ul className="space-y-2">
              {containers.map((c) => (
                <li key={c.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid={`container-card-${c.number}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-mono text-sm font-bold text-slate-900">
                        {c.number}
                        <StatusPill status={c.status} />
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {c.size}
                        {c.carrier ? ` · ${c.carrier}` : ''}
                        {c.vessel ? ` · ${c.vessel}` : ''}
                        {c._count?.groups ? ` · ${c._count.groups} groupage(s)` : ''}
                      </p>
                      {(c.etdAt || c.etaAt) && (
                        <p className="text-[11px] text-slate-400">
                          {c.etdAt ? `ETD ${fmtDate(c.etdAt)}` : ''} {c.etaAt ? `· ETA ${fmtDate(c.etaAt)}` : ''}
                        </p>
                      )}
                    </div>
                    {canWrite && CONTAINER_TRANSITIONS[c.status] && c.status !== 'CLOSED' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void transitionContainer(c.id, CONTAINER_TRANSITIONS[c.status])}
                        disabled={busy}
                        className="min-h-9 rounded-lg text-[11px]"
                      >
                        → {CONTAINER_TRANSITIONS[c.status]}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ))}
      </main>

      {/* Sheet création conteneur */}
      <BottomSheet open={containerSheet} onOpenChange={setContainerSheet} title="Nouveau conteneur">
        <div className="space-y-3 pb-4">
          {(
            [
              { key: 'number', label: 'Numéro (ISO 6346) *', ph: 'MSCU1234567' },
              { key: 'seal', label: 'Plomb', ph: 'PL-123456' },
              { key: 'carrier', label: 'Compagnie', ph: 'MSC' },
              { key: 'vessel', label: 'Navire', ph: 'MSC Anna' },
              { key: 'originPort', label: 'Port chargement', ph: 'Dubaï' },
              { key: 'destPort', label: 'Port déchargement', ph: 'Kinshasa' },
            ] as const
          ).map((f) => (
            <div key={f.key} className="space-y-1">
              <Label className="text-xs font-bold text-slate-700">{f.label}</Label>
              <Input data-testid={`c-${f.key}`} value={cForm[f.key]} onChange={(e) => setCForm((s) => ({ ...s, [f.key]: e.target.value }))} placeholder={f.ph} className="min-h-11 rounded-xl" />
            </div>
          ))}
          <div className="space-y-1">
            <Label className="text-xs font-bold text-slate-700">Taille</Label>
            <div className="flex gap-1.5">
              {(['20DV', '40DV', '40HC', 'LCL'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setCForm((f) => ({ ...f, size: s }))}
                  className={`min-h-9 rounded-lg px-3 text-xs font-bold ${cForm.size === s ? 'bg-[#0B5FFF] text-white' : 'bg-slate-100 text-slate-600'}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-slate-700">ETD</Label>
              <Input type="date" value={cForm.etdAt} onChange={(e) => setCForm((s) => ({ ...s, etdAt: e.target.value }))} className="min-h-11 rounded-xl" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold text-slate-700">ETA</Label>
              <Input type="date" value={cForm.etaAt} onChange={(e) => setCForm((s) => ({ ...s, etaAt: e.target.value }))} className="min-h-11 rounded-xl" />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-bold text-slate-700">Notes internes</Label>
            <Textarea value={cForm.notes} onChange={(e) => setCForm((s) => ({ ...s, notes: e.target.value }))} rows={2} className="rounded-xl" />
          </div>
          <Button onClick={createContainer} disabled={busy} className="min-h-11 w-full rounded-xl" data-testid="c-save">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Créer le conteneur'}
          </Button>
        </div>
      </BottomSheet>

      {/* Sheet création groupage */}
      <BottomSheet open={groupSheet} onOpenChange={setGroupSheet} title="Nouveau groupage">
        <div className="space-y-3 pb-4">
          <div className="space-y-1">
            <Label className="text-xs font-bold text-slate-700">Nom du groupage *</Label>
            <Input data-testid="g-name" value={gForm.name} onChange={(e) => setGForm((s) => ({ ...s, name: e.target.value }))} placeholder="Groupage Kinshasa — Décembre" className="min-h-11 rounded-xl" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-bold text-slate-700">Type</Label>
            <div className="flex gap-1.5">
              {(['GROUPAGE', 'FCL', 'LCL'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setGForm((f) => ({ ...f, type: t }))}
                  className={`min-h-9 rounded-lg px-3 text-xs font-bold ${gForm.type === t ? 'bg-[#0B5FFF] text-white' : 'bg-slate-100 text-slate-600'}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-bold text-slate-700">Conteneur (optionnel)</Label>
            <select
              value={gForm.containerId}
              onChange={(e) => setGForm((s) => ({ ...s, containerId: e.target.value }))}
              className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
            >
              <option value="">— Sans conteneur —</option>
              {(containers ?? [])
                .filter((c) => c.status !== 'CLOSED')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.number} ({c.size})
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-bold text-slate-700">Notes</Label>
            <Textarea value={gForm.notes} onChange={(e) => setGForm((s) => ({ ...s, notes: e.target.value }))} rows={2} className="rounded-xl" />
          </div>
          <Button onClick={createGroup} disabled={busy} className="min-h-11 w-full rounded-xl" data-testid="g-save">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Créer le groupage'}
          </Button>
        </div>
      </BottomSheet>

      {/* Sheet détail groupage (membres) */}
      <BottomSheet open={!!detailGroup} onOpenChange={(v) => !v && setDetailGroup(null)} title={detailGroup ? `${detailGroup.reference} — ${detailGroup.name}` : ''}>
        {detailGroup && (
          <div className="space-y-4 pb-4">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
              <div className="flex items-center gap-2">
                <StatusPill status={detailGroup.status} />
                <span className="text-[11px] text-slate-500">{detailGroup.container ? `Conteneur ${detailGroup.container.number}` : 'Sans conteneur'}</span>
              </div>
              {canWrite && detailGroup.status !== 'CLOSED' && GROUP_TRANSITIONS[detailGroup.status] && (
                <Button size="sm" onClick={() => void transitionGroup(detailGroup.id, GROUP_TRANSITIONS[detailGroup.status])} disabled={busy} className="min-h-9 rounded-lg text-[11px]" data-testid="btn-transition-group">
                  → {GROUP_TRANSITIONS[detailGroup.status]}
                </Button>
              )}
            </div>

            {/* Membres */}
            <div>
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Colis du groupage ({detailGroup.members.length})</p>
              {detailGroup.members.length === 0 ? (
                <p className="text-xs text-slate-400">Aucun colis — recherchez et ajoutez ci-dessous.</p>
              ) : (
                <ul className="space-y-2">
                  {detailGroup.members.map((m) => (
                    <li key={m.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3" data-testid={`member-${m.shipment.number}`}>
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-bold text-slate-900">{m.shipment.number}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          {m.shipment.client.name} · {m.shipment.destination} · {m.shipment.status}
                        </p>
                      </div>
                      {canWrite && detailGroup.status !== 'CLOSED' && (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={m.clientVisible ? 'Masquer du portail' : 'Rendre visible'} onClick={() => void toggleVisibility(m)}>
                            {m.clientVisible ? <Eye className="h-4 w-4 text-emerald-600" /> : <EyeOff className="h-4 w-4 text-slate-400" />}
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Retirer du groupage" onClick={() => void removeMember(m)}>
                            <UserMinus className="h-4 w-4 text-red-400" />
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Ajout membre */}
            {canWrite && detailGroup.status !== 'CLOSED' && (
              <div className="rounded-xl border border-dashed border-slate-300 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <Label className="text-xs font-bold text-slate-700">Ajouter un colis</Label>
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="member-visible" className="text-[10px] text-slate-500">
                      Visible client
                    </Label>
                    <Switch id="member-visible" checked={addMemberVisible} onCheckedChange={setAddMemberVisible} />
                  </div>
                </div>
                <Input value={addMemberShipment} onChange={(e) => setAddMemberShipment(e.target.value)} placeholder="Rechercher par numéro / client…" className="min-h-11 rounded-xl" />
                {shipmentResults && shipmentResults.length > 0 && (
                  <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                    {shipmentResults.map((s) => (
                      <li key={s.id}>
                        <button type="button" onClick={() => void addMember(s.id)} disabled={busy} className="flex w-full items-center justify-between rounded-lg border border-slate-200 p-2 text-left hover:ring-1 hover:ring-[#0B5FFF]" data-testid={`shipment-option-${s.number}`}>
                          <span className="font-mono text-xs font-bold text-slate-800">{s.number}</span>
                          <span className="text-[10px] text-slate-500">
                            {s.clientName} · {s.status}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      <div className="pt-2 text-center">
        <Link href="/gestion/more" className="text-xs text-slate-400 underline">
          Retour
        </Link>
      </div>
    </div>
  )
}
