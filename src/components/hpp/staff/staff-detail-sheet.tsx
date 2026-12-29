'use client'

/**
 * StaffDetailSheet — BottomSheet détail staff (Phase 7.5 GAP-ADMIN-1).
 * Infos complètes + sessions actives (révoquables) + 10 dernières actions +
 * actions : Modifier, Reset password, Force logout, Désactiver/Réactiver.
 */
import { useCallback, useEffect, useState } from 'react'
import { KeyRound, LogOut, ShieldOff, ShieldCheck, Loader2, Trash2, ChevronDown } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { RoleBadge } from '@/components/hpp/role-badge'
import { PasswordRevealDialog } from '@/components/hpp/staff/password-reveal-dialog'
import { StaffCard, timeAgo, type StaffRow } from '@/components/hpp/staff/staff-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/hpp-client'
import { toast } from 'sonner'

interface SessionRow {
  id: string
  createdAt: string
  expiresAt: string
  scope: string
}

interface DetailData {
  user: StaffRow & { tokenVersion?: number }
  sessions: SessionRow[]
  recentActions: { id: string; action: string; entity: string; entityId: string | null; createdAt: string }[]
}

export function StaffDetailSheet({
  staffId,
  open,
  onOpenChange,
  onChanged,
}: {
  staffId: string | null
  open: boolean
  onOpenChange: (v: boolean) => void
  onChanged: () => void
}) {
  const [data, setData] = useState<DetailData | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [deactivating, setDeactivating] = useState(false)
  const [reason, setReason] = useState('')
  const [revealed, setRevealed] = useState<{ name: string; email: string; password: string } | null>(null)
  const [actionsExpanded, setActionsExpanded] = useState(false)

  const load = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const d = await api<DetailData>(`/api/gestion/users/${id}`)
      setData(d)
    } catch {
      toast.error('Chargement impossible')
    } finally {
      setLoading(false)
    }
  }, [])

  // Chargement à l'ouverture du sheet (fetch réseau — autorisé en effect)
  useEffect(() => {
    if (open && staffId) void load(staffId)
    if (!open) setData(null)
  }, [open, staffId, load])

  async function refresh() {
    if (staffId) await load(staffId)
    onChanged()
  }

  async function resetPassword() {
    if (!staffId || !data) return
    setBusy(true)
    try {
      const res = await api<{ tempPassword: string }>(`/api/gestion/users/${staffId}/reset-password`, { method: 'POST' })
      onOpenChange(false)
      setRevealed({ name: data.user.name, email: data.user.email, password: res.tempPassword })
      onChanged()
    } catch (e) {
      toast.error('Reset impossible', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(false)
    }
  }

  async function deactivate() {
    if (!staffId) return
    setBusy(true)
    try {
      await api(`/api/gestion/users/${staffId}/deactivate`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() || 'Désactivation depuis la gestion de l\u2019équipe' }),
      })
      toast('Compte désactivé', { description: 'Toutes les sessions ont été révoquées.' })
      setDeactivating(false)
      setReason('')
      await refresh()
    } catch (e) {
      toast.error('Action refusée', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(false)
    }
  }

  async function reactivate() {
    if (!staffId) return
    setBusy(true)
    try {
      await api(`/api/gestion/users/${staffId}/reactivate`, { method: 'POST' })
      toast('Compte réactivé')
      await refresh()
    } catch (e) {
      toast.error('Action refusée', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(false)
    }
  }

  async function forceLogout() {
    if (!staffId) return
    setBusy(true)
    try {
      await api(`/api/gestion/users/${staffId}/logout`, { method: 'POST' })
      toast('Sessions invalidées (force logout)')
      await refresh()
    } catch (e) {
      toast.error('Action refusée', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(false)
    }
  }

  async function revokeSession(sid: string) {
    if (!staffId) return
    try {
      await api(`/api/gestion/users/${staffId}/sessions/${sid}`, { method: 'DELETE' })
      toast('Session révoquée')
      await refresh()
    } catch (e) {
      toast.error('Révocation impossible', { description: e instanceof Error ? e.message : '' })
    }
  }

  const u = data?.user

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={(v) => {
          onOpenChange(v)
        }}
        title="Détail du membre"
      >
        {loading && (
          <div className="flex items-center justify-center py-10" data-testid="staff-detail-loading">
            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
          </div>
        )}
        {!loading && u && (
          <div className="space-y-5 pt-1 pb-6">
            <StaffCard staff={u} />

            <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">Sessions actives ({data?.sessions.length ?? 0})</h3>
              <ul className="mt-2 space-y-2" data-testid="staff-sessions">
                {(data?.sessions.length ?? 0) === 0 && <li className="text-xs text-slate-400">Aucune session active.</li>}
                {data?.sessions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-700">Ouverte {timeAgo(s.createdAt)}</span>
                      <span className="block text-[11px] text-slate-400">
                        {s.scope} · expire {timeAgo(s.expiresAt) === 'jamais' ? 'plus tard' : `dans ${s.expiresAt}`}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 shrink-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      onClick={() => revokeSession(s.id)}
                      aria-label="Révoquer cette session"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <button
                type="button"
                className="flex w-full items-center justify-between"
                onClick={() => setActionsExpanded((v) => !v)}
              >
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">Dernières actions</h3>
                <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${actionsExpanded ? 'rotate-180' : ''}`} />
              </button>
              {actionsExpanded && (
                <ul className="mt-2 space-y-1.5" data-testid="staff-recent-actions">
                  {(data?.recentActions.length ?? 0) === 0 && <li className="text-xs text-slate-400">Aucune action enregistrée.</li>}
                  {data?.recentActions.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700">{a.action}</span>
                      <span className="text-slate-400">{a.entity} · {timeAgo(a.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {!deactivating && (
              <div className="grid grid-cols-2 gap-2">
                {u.isActive ? (
                  <Button
                    variant="outline"
                    className="h-11 rounded-xl text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    disabled={busy}
                    data-testid="staff-deactivate"
                    onClick={() => setDeactivating(true)}
                  >
                    <ShieldOff className="h-4 w-4" /> Désactiver
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="h-11 rounded-xl text-teal-700 hover:bg-teal-50"
                    disabled={busy}
                    data-testid="staff-reactivate"
                    onClick={reactivate}
                  >
                    <ShieldCheck className="h-4 w-4" /> Réactiver
                  </Button>
                )}
                <Button
                  variant="outline"
                  className="h-11 rounded-xl"
                  disabled={busy}
                  data-testid="staff-reset-password"
                  onClick={resetPassword}
                >
                  <KeyRound className="h-4 w-4" /> Reset password
                </Button>
                <Button
                  variant="outline"
                  className="h-11 col-span-2 rounded-xl"
                  disabled={busy}
                  data-testid="staff-force-logout"
                  onClick={forceLogout}
                >
                  <LogOut className="h-4 w-4" /> Forcer la déconnexion
                </Button>
              </div>
            )}

            {deactivating && (
              <div className="space-y-2 rounded-2xl bg-rose-50 p-4 ring-1 ring-rose-200" data-testid="staff-deactivate-form">
                <Label className="text-xs font-semibold text-rose-700">Motif de désactivation</Label>
                <Input
                  data-testid="staff-deactivate-reason"
                  placeholder="Ex : fin de contrat, erreur d'embauche…"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="flex gap-2 pt-1">
                  <Button className="h-10 flex-1 rounded-xl bg-rose-600 font-semibold hover:bg-rose-700" disabled={busy} onClick={deactivate}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirmer la désactivation'}
                  </Button>
                  <Button variant="outline" className="h-10 flex-1 rounded-xl" disabled={busy} onClick={() => setDeactivating(false)}>
                    Annuler
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </BottomSheet>
      <PasswordRevealDialog key={revealed?.password ?? "none"} revealed={revealed} onClose={() => setRevealed(null)} />
    </>
  )
}
