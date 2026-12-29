'use client'

/**
 * /gestion/more/users — Équipe (Phase 7.5 GAP-ADMIN-1, ADMIN only).
 * Liste staff filtrable + création (password temp UNE fois) + détail
 * (sessions, actions, reset password, désactivation/réactivation).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, UserPlus, SlidersHorizontal, X, Users } from 'lucide-react'
import { AppHeader } from '@/components/hpp/app-header'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { SwipeableRow } from '@/components/hpp/swipeable-row'
import { StaffCard, type StaffRow } from '@/components/hpp/staff/staff-card'
import { StaffCreateSheet } from '@/components/hpp/staff/staff-create-sheet'
import { StaffDetailSheet } from '@/components/hpp/staff/staff-detail-sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { api } from '@/lib/hpp-client'
import { toast } from 'sonner'

type RoleFilter = 'ALL' | 'ADMIN' | 'COMMERCIAL' | 'OPERATIONS'
type ActiveFilter = 'ALL' | 'true' | 'false'
type SortKey = 'lastLogin' | 'name' | 'role'

export default function GestionUsersPage() {
  const [staff, setStaff] = useState<StaffRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [showDetail, setShowDetail] = useState(false)
  const [deactivating, setDeactivating] = useState<StaffRow | null>(null)
  const [deactReason, setDeactReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [filters, setFilters] = useState<{ role: RoleFilter; active: ActiveFilter; sort: SortKey }>({
    role: 'ALL',
    active: 'ALL',
    sort: 'lastLogin',
  })

  const load = useCallback(async () => {
    try {
      const sp = new URLSearchParams()
      if (filters.role !== 'ALL') sp.set('role', filters.role)
      if (filters.active !== 'ALL') sp.set('active', filters.active)
      if (filters.sort !== 'lastLogin') sp.set('sort', filters.sort)
      const d = await api<{ items: StaffRow[] }>(`/api/gestion/users?${sp.toString()}`)
      setStaff(d.items)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Accès refusé')
      setStaff(null)
    }
  }, [filters])

  useEffect(() => {
    void load()
  }, [load])

  const visible = useMemo(() => {
    let items = staff ?? []
    if (search.trim().length >= 1) {
      const q = search.trim().toLowerCase()
      items = items.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    }
    return items
  }, [staff, search])

  const activeCount = useMemo(() => (staff ?? []).filter((u) => u.isActive).length, [staff])

  async function confirmDeactivate() {
    if (!deactivating) return
    setBusy(true)
    try {
      await api(`/api/gestion/users/${deactivating.id}/deactivate`, {
        method: 'POST',
        body: JSON.stringify({ reason: deactReason.trim() || 'Désactivation depuis la liste équipe' }),
      })
      toast(`${deactivating.name} désactivé`, { description: 'Sessions révoquées, accès bloqué.' })
      setDeactivating(null)
      setDeactReason('')
      await load()
    } catch (e) {
      toast.error('Action refusée', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(false)
    }
  }

  async function resetFromRow(u: StaffRow) {
    try {
      const res = await api<{ tempPassword: string }>(`/api/gestion/users/${u.id}/reset-password`, { method: 'POST' })
      // Le password temp n'est montré UNE fois : copie presse-papier + toast.
      try {
        await navigator.clipboard.writeText(res.tempPassword)
        toast(`Password temp copié — ${u.name}`, { description: 'Collez-le dans un canal sécurisé. Il ne sera plus jamais affiché.' })
      } catch {
        toast.error('Password généré', { description: 'Copie presse-papier indisponible — refaites un reset depuis le détail.' })
      }
      await load()
    } catch (e) {
      toast.error('Reset impossible', { description: e instanceof Error ? e.message : '' })
    }
  }

  function openDetail(u: StaffRow) {
    setDetailId(u.id)
    setShowDetail(true)
  }

  if (error) {
    return (
      <div className="space-y-4">
        <AppHeader title="Équipe" backHref="/gestion/more" />
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200" data-testid="users-forbidden">
          <Users className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-700">Accès réservé aux ADMIN</p>
          <p className="mt-1 text-xs text-slate-400">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <AppHeader title="Équipe" backHref="/gestion/more" />

      {/* Barre recherche + filtres + création */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            data-testid="staff-search"
            placeholder="Rechercher un nom ou email…"
            className="h-11 rounded-xl bg-white pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Rechercher un membre"
          />
        </div>
        <Button
          variant="outline"
          size="icon"
          className="h-11 w-11 shrink-0 rounded-xl bg-white"
          aria-label="Filtres"
          data-testid="staff-filters-btn"
          onClick={() => setShowFilters(true)}
        >
          <SlidersHorizontal className="h-4 w-4" />
        </Button>
        <Button
          className="h-11 w-11 shrink-0 rounded-xl bg-[#0B5FFF] hover:bg-[#0950e0]"
          aria-label="Créer un membre"
          data-testid="staff-create-btn"
          onClick={() => setShowCreate(true)}
        >
          <UserPlus className="h-4 w-4" />
        </Button>
      </div>

      {/* Filtres actifs (chips) */}
      {(filters.role !== 'ALL' || filters.active !== 'ALL' || filters.sort !== 'lastLogin') && (
        <div className="flex flex-wrap gap-2" data-testid="staff-filter-chips">
          {filters.role !== 'ALL' && (
            <button className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700" onClick={() => setFilters((f) => ({ ...f, role: 'ALL' }))}>
              {filters.role} <X className="h-3 w-3" />
            </button>
          )}
          {filters.active !== 'ALL' && (
            <button className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700" onClick={() => setFilters((f) => ({ ...f, active: 'ALL' }))}>
              {filters.active === 'true' ? 'Actifs' : 'Inactifs'} <X className="h-3 w-3" />
            </button>
          )}
          {filters.sort !== 'lastLogin' && (
            <button className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700" onClick={() => setFilters((f) => ({ ...f, sort: 'lastLogin' }))}>
              Tri : {filters.sort} <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {/* Stats */}
      <p className="text-xs text-slate-500" data-testid="staff-count">
        {staff === null ? 'Chargement…' : `${visible.length} membre${visible.length > 1 ? 's' : ''} · ${activeCount} actif${activeCount > 1 ? 's' : ''}`}
      </p>

      {/* Liste */}
      <div className="space-y-2.5" data-testid="staff-list">
        {staff === null && <div className="h-24 animate-pulse rounded-2xl bg-white" />}
        {staff !== null && visible.length === 0 && (
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
            <Users className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-3 text-sm text-slate-500">Aucun membre trouvé</p>
          </div>
        )}
        {visible.map((u) => (
          <SwipeableRow
            key={u.id}
            testId={`staff-swipe-${u.email}`}
            leftAction={
              u.isActive
                ? { label: 'Désactiver', bg: 'bg-rose-500 text-white', onAction: () => setDeactivating(u) }
                : {
                    label: 'Réactiver',
                    bg: 'bg-teal-600 text-white',
                    onAction: () => {
                      void (async () => {
                        try {
                          await api(`/api/gestion/users/${u.id}/reactivate`, { method: 'POST' })
                          toast(`${u.name} réactivé`)
                          await load()
                        } catch (e) {
                          toast.error('Action refusée', { description: e instanceof Error ? e.message : '' })
                        }
                      })()
                    },
                  }
            }
            rightAction={{ label: 'Reset password', bg: 'bg-amber-500 text-white', onAction: () => void resetFromRow(u) }}
          >
            <StaffCard staff={u} onOpen={() => openDetail(u)} testId={`staff-card-${u.email}`} />
          </SwipeableRow>
        ))}
      </div>

      {/* Filtres sheet */}
      <BottomSheet open={showFilters} onOpenChange={setShowFilters} title="Filtres & tri">
        <div className="space-y-5 pt-2 pb-6">
          <div className="space-y-1.5">
            <Label>Rôle</Label>
            <div className="grid grid-cols-4 gap-2">
              {(['ALL', 'ADMIN', 'COMMERCIAL', 'OPERATIONS'] as RoleFilter[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setFilters((f) => ({ ...f, role: r }))}
                  className={`rounded-xl border px-1 py-2 text-[11px] font-semibold ${filters.role === r ? 'border-[#0B5FFF] bg-blue-50 text-[#0B5FFF]' : 'border-slate-200 text-slate-600'}`}
                >
                  {r === 'ALL' ? 'Tous' : r}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Statut</Label>
            <div className="grid grid-cols-3 gap-2">
              {([
                ['ALL', 'Tous'],
                ['true', 'Actifs'],
                ['false', 'Inactifs'],
              ] as [ActiveFilter, string][]).map(([v, label]) => (
                <button
                  key={v}
                  onClick={() => setFilters((f) => ({ ...f, active: v }))}
                  className={`rounded-xl border px-1 py-2 text-xs font-semibold ${filters.active === v ? 'border-[#0B5FFF] bg-blue-50 text-[#0B5FFF]' : 'border-slate-200 text-slate-600'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Tri</Label>
            <RadioGroup value={filters.sort} onValueChange={(v) => setFilters((f) => ({ ...f, sort: v as SortKey }))}>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="lastLogin" id="sort-login" />
                <Label htmlFor="sort-login" className="font-normal">Dernière connexion (récent d&apos;abord)</Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="name" id="sort-name" />
                <Label htmlFor="sort-name" className="font-normal">Nom (A-Z)</Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="role" id="sort-role" />
                <Label htmlFor="sort-role" className="font-normal">Rôle</Label>
              </div>
            </RadioGroup>
          </div>
          <Button className="h-11 w-full rounded-xl bg-[#0B5FFF] font-semibold hover:bg-[#0950e0]" onClick={() => setShowFilters(false)}>
            Appliquer
          </Button>
        </div>
      </BottomSheet>

      {/* Création */}
      <StaffCreateSheet open={showCreate} onOpenChange={setShowCreate} onCreated={load} />

      {/* Détail */}
      <StaffDetailSheet
        staffId={detailId}
        open={showDetail}
        onOpenChange={setShowDetail}
        onChanged={load}
      />

      {/* Désactivation rapide (swipe gauche) */}
      <BottomSheet open={Boolean(deactivating)} onOpenChange={(v) => (!v ? setDeactivating(null) : undefined)} title={`Désactiver ${deactivating?.name ?? ''}`}>
        <div className="space-y-3 pt-2 pb-6" data-testid="staff-deactivate-sheet">
          <p className="text-xs text-slate-500">
            Le compte perdra immédiatement l&apos;accès (sessions révoquées). Le motif est tracé dans le journal d&apos;audit.
          </p>
          <Input
            data-testid="staff-quick-deact-reason"
            placeholder="Motif (ex : fin de contrat)"
            value={deactReason}
            onChange={(e) => setDeactReason(e.target.value)}
          />
          <Button
            className="h-11 w-full rounded-xl bg-rose-600 font-semibold hover:bg-rose-700"
            disabled={busy}
            onClick={confirmDeactivate}
          >
            Confirmer la désactivation
          </Button>
        </div>
      </BottomSheet>
    </div>
  )
}
