'use client'

/**
 * Vue dashboard staff Phase 2 (§3.4) — 5 KPI cards, BarChart Recharts 30j,
 * tâches (retard/aujourd'hui/à venir), listes à traiter.
 * RSC initial + auto-refresh 60s via /api/gestion/dashboard + PullToRefresh.
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { Inbox, Users, FileText, Package, Wallet, AlarmClock, CalendarClock, ArrowRight, TrendingUp } from 'lucide-react'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { KpiCard } from '@/components/hpp/kpi-card'
import { BadgeDollarSign, Receipt } from 'lucide-react'
import { PullToRefresh } from '@/components/hpp/pull-to-refresh'
import { StatusPill } from '@/components/hpp/status-pill'
import type { DashboardData } from '@/lib/hpp-dashboard'

// Recharts chargé en lazy (bundle initial < 200 KB gzip — budget ratifié A-8).
const BarChartLazy = dynamic(
  () => import('@/components/hpp/dashboard-chart'),
  { ssr: false, loading: () => <div className="h-44 animate-pulse rounded-xl bg-slate-100" /> },
)

const fmtMoney = (n: number) => new Intl.NumberFormat('fr-FR').format(Math.round(n))

export function GestionDashboardView({ initial, userId, role }: { initial: DashboardData; userId: string; role: string }) {
  const [d, setD] = useState<DashboardData>(initial)
  const [offline, setOffline] = useState(false)
  const [today, setToday] = useState('')

  // Auto-refresh 60s (§3.4) + détection hors ligne (cache dernier état).
  useEffect(() => {
    const iv = setInterval(async () => {
      if (!navigator.onLine) {
        setOffline(true)
        return
      }
      try {
        const data = await api<DashboardData>('/api/gestion/dashboard')
        setD(data)
        setOffline(false)
      } catch {
        /* garde le dernier état */
      }
    }, 60000)
    return () => clearInterval(iv)
  }, [userId, role])

  useEffect(() => {
    setToday(new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()))
  }, [])

  async function refresh() {
    if (!navigator.onLine) return
    try {
      const data = await api<DashboardData>('/api/gestion/dashboard')
      setD(data)
    } catch {
      /* garde le dernier état */
    }
  }

  return (
    <PullToRefresh onRefresh={refresh}>
      <div className="space-y-5">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{today}</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-900">
              Bonjour {role === 'ADMIN' ? 'Administrateur' : 'équipe HPP'}
            </h1>
            <p className="mt-0.5 text-xs text-gray-500">Vue temps réel — actualisation toutes les 60 s</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {d.kpis.clientsPending > 0 && (
              <Link href="/gestion/clients" className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900">
                {d.kpis.clientsPending} accès à valider
              </Link>
            )}
            <Link href="/gestion/quotes/new" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-500 px-3.5 text-xs font-semibold text-white shadow-elevation-1 transition-colors hover:bg-navy-600 active:scale-[0.98]">
              <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Nouveau devis
            </Link>
            <Link href="/gestion/shipments/new" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-50 active:scale-[0.98]">
              <Package className="h-3.5 w-3.5" aria-hidden="true" /> Nouvelle expédition
            </Link>
          </div>
        </header>

        {offline && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs font-semibold text-amber-900">
            Hors ligne — dernier état connu affiché.
          </div>
        )}

        {/* 5 KPI cards */}
        <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <KpiCard label="Demandes 24 h" value={d.kpis.newRequests24h} icon={Inbox} delta={d.kpis.requests24hDelta} testId="requests24h" href="/gestion/pipeline" />
          <KpiCard label="Clients actifs" value={d.kpis.clientsActive} icon={Users} testId="clientsActive" href="/gestion/clients" />
          <KpiCard label="Devis en attente" value={d.kpis.quotesPending} icon={FileText} testId="quotesPending" href="/gestion/quotes" />
          <KpiCard label="Colis en transit" value={d.kpis.shipmentsTransit} icon={Package} testId="shipmentsTransit" href="/gestion/shipments" />
          <KpiCard label="Revenus du mois" value={`${fmtMoney(d.kpis.revenueMonth)} $`} icon={Wallet} delta={d.kpis.revenueDelta} testId="revenueMonth" />
          <KpiCard label="Devis acceptés (mois)" value={d.kpis.quotesAcceptedMonth} icon={FileText} sub={`${fmtMoney(d.kpis.quotesAcceptedMonthTotal)} $${d.kpis.conversionRate !== null ? ` · conversion ${d.kpis.conversionRate} %` : ''}`} testId="quotesAccepted" href="/gestion/quotes" />
          <KpiCard label="Factures impayées" value={d.kpis.invoicesUnpaid} icon={Receipt} sub={`${fmtMoney(d.kpis.invoicesUnpaidTotal)} $ dus`} testId="invoicesUnpaid" href="/gestion/invoices" />
          <KpiCard label="Paiements reçus (mois)" value={`${fmtMoney(d.kpis.paymentsMonth)} $`} icon={BadgeDollarSign} delta={d.kpis.paymentsDelta} testId="paymentsMonth" href="/gestion/payments" />
          <KpiCard label="Factures émises (mois)" value={d.kpis.invoicesIssuedMonth} icon={TrendingUp} sub={`${fmtMoney(d.kpis.invoicesIssuedMonthTotal)} $`} testId="invoicesIssued" href="/gestion/invoices" />
        </section>

        {/* Graphique 30 jours */}
        <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-elevation-1">
          <h2 className="mb-2 text-sm font-bold text-slate-900">Demandes — 30 derniers jours</h2>
          <BarChartLazy data={d.chart} />
        </section>

        {/* Tâches */}
        <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-elevation-1">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Mes tâches</h2>
            <Link href="/gestion/followups" className="flex items-center gap-1 text-xs font-semibold text-navy-500">
              Voir tout <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-xl bg-red-50 p-2.5">
              <span className="flex items-center gap-2 text-sm font-semibold text-red-800">
                <AlarmClock className="h-4 w-4" /> En retard
              </span>
              <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white" data-hpp-kpi-value="overdueTasks">{d.tasks.overdueCount}</span>
            </div>
            {d.tasks.overdue.slice(0, 5).map((t) => (
              <Link key={t.id} href={`/gestion/clients/${t.clientId}`} className="block rounded-xl border border-slate-200 p-2.5">
                <p className="text-sm font-semibold text-slate-900">{t.title}</p>
                <p className="text-xs text-slate-500">{t.clientName} · échéance {fmtDateTime(t.dueAt)}</p>
              </Link>
            ))}
            <div className="mt-2 text-xs font-semibold text-slate-700">
              <span className="flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" /> Aujourd&apos;hui</span>
            </div>
            {d.tasks.today.length === 0 ? (
              <p className="text-xs text-slate-500">Rien aujourd&apos;hui.</p>
            ) : (
              d.tasks.today.slice(0, 5).map((t) => (
                <Link key={t.id} href={`/gestion/clients/${t.clientId}`} className="block rounded-xl border border-slate-200 p-2.5">
                  <p className="text-sm font-semibold text-slate-900">{t.title}</p>
                  <p className="text-xs text-slate-500">{t.clientName}</p>
                </Link>
              ))
            )}
            <p className="text-xs text-slate-500">{d.tasks.upcomingCount} tâche(s) à venir (7 jours)</p>
          </div>
        </section>

        {/* À traiter */}
        <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-elevation-1">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">À traiter</h2>
            <Link href="/gestion/pipeline" className="flex items-center gap-1 text-xs font-semibold text-navy-500">
              Voir pipeline <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          {d.toProcess.requests.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune demande nouvelle.</p>
          ) : (
            <ul className="space-y-2">
              {d.toProcess.requests.map((r) => (
                <li key={r.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-bold text-navy-500">{r.reference}</p>
                    <p className="truncate text-sm text-slate-800">{r.name} — {r.service}</p>
                  </div>
                  <StatusPill status="NEW" className="scale-90 shrink-0" />
                </li>
              ))}
            </ul>
          )}
          {d.toProcess.quotesSent.length > 0 && (
            <>
              <h3 className="mb-1.5 mt-3 text-xs font-bold uppercase tracking-wide text-slate-500">Devis envoyés sans réponse &gt; 3 j</h3>
              <ul className="space-y-1.5">
                {d.toProcess.quotesSent.map((q) => (
                  <li key={q.id} className="flex items-center justify-between rounded-xl bg-amber-50 p-2 text-xs">
                    <span className="font-mono font-bold text-slate-800">{q.number}</span>
                    <span className="text-slate-600">{q.clientName} · {q.daysSince}j</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {d.toProcess.invoicesOverdue.length > 0 && (
            <>
              <h3 className="mb-1.5 mt-3 text-xs font-bold uppercase tracking-wide text-slate-500">Factures impayées &gt; 30 j</h3>
              <ul className="space-y-1.5">
                {d.toProcess.invoicesOverdue.map((i) => (
                  <li key={i.id} className="flex items-center justify-between rounded-xl bg-red-50 p-2 text-xs">
                    <a href={`/gestion/invoices/${i.id}`} className="font-mono font-bold text-red-700 underline">{i.number ?? 'Brouillon'}</a>
                    <span className="text-slate-600">{i.clientName} · {Math.round(i.total)} {i.currency} · {i.daysLate}j de retard</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {d.toProcess.ordersPending.length > 0 && (
            <>
              <h3 className="mb-1.5 mt-3 text-xs font-bold uppercase tracking-wide text-slate-500">Commandes en attente &gt; 3 j</h3>
              <ul className="space-y-1.5">
                {d.toProcess.ordersPending.map((o) => (
                  <li key={o.id} className="flex items-center justify-between rounded-xl bg-blue-50 p-2 text-xs">
                    <a href={`/gestion/orders/${o.id}`} className="font-mono font-bold text-navy-500 underline">{o.number}</a>
                    <span className="text-slate-600">{o.clientName} · {o.daysSince}j</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {/* Derniers colis */}
        <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-elevation-1">
          <h2 className="mb-2 text-sm font-bold text-slate-900">Dernières expéditions</h2>
          <ul className="space-y-2">
            {d.recentShipments.map((s) => (
              <li key={s.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-2.5">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-bold text-slate-700">{s.number}</p>
                  <p className="truncate text-xs text-slate-500">{s.destination} · {fmtDateTime(s.updatedAt)}</p>
                </div>
                <StatusPill status={s.status} className="scale-90 shrink-0" />
              </li>
            ))}
          </ul>
        </section>
        <p className="flex items-center justify-center gap-1 pb-4 text-[10px] text-slate-400">
          <TrendingUp className="h-3 w-3" /> Données rafraîchies toutes les 60 s
        </p>
      </div>
    </PullToRefresh>
  )
}
