'use client'

/**
 * /gestion/my-clients — Mon portefeuille (Phase 2 §3.5).
 * KPI header, mes leads à approuver, mes clients actifs, mes tâches en retard.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Briefcase, AlarmClock, UserCheck, CheckCircle2, XCircle, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { api, fmtDate, daysAgo } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { StatusPill } from '@/components/hpp/status-pill'
import { PullToRefresh } from '@/components/hpp/pull-to-refresh'
import { ClientRowLink, activityLabel, type ClientRowData } from '@/components/hpp/client-row'
import { FollowUpCard, type FollowUpData } from '@/components/hpp/followup-card'

interface MyClientsData {
  kpis: { portfolioCount: number; overdueCount: number; pendingLeads: number }
  leadsToApprove: { id: string; name: string; email?: string | null; phone?: string | null; createdAt: string }[]
  activeClients: (ClientRowData & { createdAt: string; tags: { tag: string; color: string }[] })[]
  overdueTasks: { id: string; title: string; dueAt: string; clientName: string; clientId: string }[]
}

export default function MyClientsPage() {
  const [d, setD] = useState<MyClientsData | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(() => {
    api<MyClientsData>('/api/gestion/my-clients')
      .then((data) => setD(data))
      .catch(() => setD(null))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function refresh() {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  async function moderate(id: string, next: 'ACTIVE' | 'REJECTED') {
    try {
      await api(`/api/gestion/clients/${id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) })
      toast(next === 'ACTIVE' ? 'Lead approuvé' : 'Lead rejeté')
      load()
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    }
  }

  if (d === null) return <SkeletonList rows={6} />

  return (
    <PullToRefresh onRefresh={refresh}>
      <div className="space-y-4">
        <header>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Briefcase className="h-5 w-5 text-[#0B5FFF]" /> Mon portefeuille
          </h1>
          <p className="text-xs text-slate-600">Clients, leads et tâches qui me sont assignés</p>
        </header>

        {/* KPI header */}
        <section className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl bg-white p-3 text-center shadow-sm ring-1 ring-slate-200" data-hpp-kpi-card="portfolio">
            <p className="text-2xl font-bold text-slate-900" data-hpp-kpi-value>{d.kpis.portfolioCount}</p>
            <p className="text-[10px] font-semibold text-slate-600">Clients</p>
          </div>
          <div className="rounded-2xl bg-red-50 p-3 text-center shadow-sm ring-1 ring-red-200" data-hpp-kpi-card="overdue">
            <p className="text-2xl font-bold text-red-700" data-hpp-kpi-value>{d.kpis.overdueCount}</p>
            <p className="text-[10px] font-semibold text-red-700">Tâches en retard</p>
          </div>
          <div className="rounded-2xl bg-amber-50 p-3 text-center shadow-sm ring-1 ring-amber-200" data-hpp-kpi-card="pendingLeads">
            <p className="text-2xl font-bold text-amber-800" data-hpp-kpi-value>{d.kpis.pendingLeads}</p>
            <p className="text-[10px] font-semibold text-amber-800">Leads à valider</p>
          </div>
        </section>

        {/* Leads à approuver */}
        {d.leadsToApprove.length > 0 && (
          <section>
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <UserCheck className="h-4 w-4 text-amber-600" /> Mes leads à approuver ({d.leadsToApprove.length})
            </h2>
            <ul className="space-y-2">
              {d.leadsToApprove.map((l) => (
                <li key={l.id} className="rounded-2xl border border-amber-200 bg-white p-3 shadow-sm">
                  <Link href={`/gestion/clients/${l.id}`} className="flex items-center justify-between">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{l.name}</p>
                      <p className="truncate text-xs text-slate-600">{l.email}{l.phone ? ` · ${l.phone}` : ''}</p>
                      <p className="text-[10px] text-slate-500">demandé le {fmtDate(l.createdAt)}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </Link>
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => moderate(l.id, 'ACTIVE')} className="flex flex-1 items-center justify-center gap-1 rounded-full bg-green-600 py-1.5 text-xs font-bold text-white">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approuver
                    </button>
                    <button type="button" onClick={() => moderate(l.id, 'REJECTED')} className="flex flex-1 items-center justify-center gap-1 rounded-full border border-red-200 py-1.5 text-xs font-bold text-red-700">
                      <XCircle className="h-3.5 w-3.5" /> Rejeter
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Mes tâches en retard */}
        {d.overdueTasks.length > 0 && (
          <section>
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <AlarmClock className="h-4 w-4 text-red-600" /> Mes tâches en retard
            </h2>
            <ul className="space-y-2">
              {d.overdueTasks.map((t) => (
                <li key={t.id}>
                  <FollowUpCard t={{ id: t.id, title: t.title, dueAt: t.dueAt, status: 'PENDING', bucket: 'OVERDUE', client: { id: t.clientId, name: t.clientName } }} showClient />
                </li>
              ))}
            </ul>
            <Link href="/gestion/followups" className="mt-1.5 block text-right text-xs font-semibold text-[#0B5FFF]">Voir toutes mes tâches →</Link>
          </section>
        )}

        {/* Mes clients actifs */}
        <section>
          <h2 className="mb-2 text-sm font-bold text-slate-900">Mes clients actifs</h2>
          {d.activeClients.length === 0 ? (
            <EmptyState icon={Briefcase} title="Portefeuille vide" description="Aucun client ne vous est encore assigné." />
          ) : (
            <ul className="space-y-2.5">
              {d.activeClients.map((c) => (
                <li key={c.id} className="rounded-2xl border border-slate-200 bg-white shadow-sm" data-hpp-client-row>
                  <ClientRowLink
                    c={{
                      ...c,
                      daysSinceActivity: daysAgo(new Date(c.lastActivityAt ?? c.createdAt)),
                      tags: c.tags,
                      overdueTasks: undefined,
                    }}
                  />
                  <p className="px-3 pb-2 text-[10px] text-slate-400">
                    {activityLabel(daysAgo(new Date(c.lastActivityAt ?? c.createdAt))) || fmtDate(c.lastActivityAt ?? c.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="pb-4">
          <StatusPill status="ACTIVE" className="hidden" />
        </div>
      </div>
    </PullToRefresh>
  )
}
