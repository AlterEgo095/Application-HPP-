'use client'

/**
 * /gestion/reports — Rapports & analytics (Phase 7.5 GAP-ADMIN-4, ADMIN + COMMERCIAL).
 * 4 sections : revenus 12 mois (bar), top clients (bar horizontal), expéditions
 * (bar + pie destinations), méthodes de paiement (pie). Sélecteur de période +
 * export CSV par rapport.
 */
import { useCallback, useEffect, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  PieChart, Pie, Cell, Legend,
} from 'recharts'
import {
  TrendingUp, TrendingDown, Users, Container, Wallet, Download,
  ChevronDown, Loader2, BarChart3,
} from 'lucide-react'
import { AppHeader } from '@/components/hpp/app-header'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/hpp-client'
import { toast } from 'sonner'

interface Revenue {
  months: { month: string; label: string; revenue: number; payments: number }[]
  total: number
  average: number
  trendPct: number
  currencyBreakdown: { currency: string; total: number }[]
}
interface TopClients {
  items: { clientId: string; name: string; invoiced: number; paid: number; recoveryPct: number; shipments: number }[]
}
interface Shipments {
  months: { month: string; label: string; count: number }[]
  total: number
  topDestinations: { destination: string; count: number }[]
  topCarriers: { carrier: string; count: number }[]
  byMode: { mode: string; count: number }[]
}
interface PayMethods {
  items: { method: string; count: number; total: number; pct: number }[]
  total: number
}

type PeriodKey = '3m' | '6m' | '12m' | 'all'
const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: '3m', label: '3 mois' },
  { key: '6m', label: '6 mois' },
  { key: '12m', label: '12 mois' },
  { key: 'all', label: 'Tout' },
]

const PIE_COLORS = ['#0B5FFF', '#14b8a6', '#f59e0b', '#8b5cf6', '#ef4444', '#64748b', '#22c55e', '#ec4899']

function KpiCard({ title, value, sub, trendPct }: { title: string; value: string; sub?: string; trendPct?: number }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="report-kpi">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{title}</p>
      <p className="mt-1 text-lg font-bold text-slate-900">{value}</p>
      {sub && <p className="text-[11px] text-slate-400">{sub}</p>}
      {trendPct !== undefined && trendPct !== 0 && (
        <p className={`mt-1 flex items-center gap-1 text-xs font-semibold ${trendPct > 0 ? 'text-teal-700' : 'text-rose-600'}`}>
          {trendPct > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          {trendPct > 0 ? '+' : ''}{trendPct}% vs mois précédent
        </p>
      )}
    </div>
  )
}

function SectionTitle({ icon: Icon, children }: { icon: typeof BarChart3; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
      <Icon className="h-4 w-4 text-[#0B5FFF]" /> {children}
    </h2>
  )
}

export default function GestionReportsPage() {
  const [period, setPeriod] = useState<PeriodKey>('12m')
  const [showPeriod, setShowPeriod] = useState(false)
  const [revenue, setRevenue] = useState<Revenue | null>(null)
  const [topClients, setTopClients] = useState<TopClients | null>(null)
  const [shipments, setShipments] = useState<Shipments | null>(null)
  const [payMethods, setPayMethods] = useState<PayMethods | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (p: PeriodKey) => {
    setLoading(true)
    try {
      const [r, t, s, m] = await Promise.all([
        api<Revenue>(`/api/gestion/reports/revenue?period=${p}`),
        api<TopClients>(`/api/gestion/reports/top-clients?period=${p}`),
        api<Shipments>(`/api/gestion/reports/shipments?period=${p}`),
        api<PayMethods>(`/api/gestion/reports/payment-methods?period=${p}`),
      ])
      setRevenue(r)
      setTopClients(t)
      setShipments(s)
      setPayMethods(m)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Accès refusé')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(period)
  }, [period, load])

  async function exportCsv(type: string) {
    try {
      const res = await fetch(`/api/gestion/reports/export?type=${type}&period=${period}`)
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.message ?? `Erreur ${res.status}`)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `report-${type}-${period}.csv`
      a.click()
      URL.revokeObjectURL(url)
      toast('Export téléchargé')
    } catch (e) {
      toast.error('Export impossible', { description: e instanceof Error ? e.message : '' })
    }
  }

  if (error) {
    return (
      <div className="space-y-4">
        <AppHeader title="Rapports" backHref="/gestion/more" />
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200" data-testid="reports-forbidden">
          <BarChart3 className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-700">Accès réservé (ADMIN + COMMERCIAL)</p>
          <p className="mt-1 text-xs text-slate-400">{error}</p>
        </div>
      </div>
    )
  }

  const activeLabel = PERIODS.find((p) => p.key === period)?.label
  const destPie = (shipments?.topDestinations ?? []).slice(0, 5).map((d, i) => ({ name: d.destination, value: d.count, color: PIE_COLORS[i % PIE_COLORS.length] }))
  const otherDestCount = (shipments?.topDestinations ?? []).slice(5).reduce((s, d) => s + d.count, 0)
  if (otherDestCount > 0) destPie.push({ name: 'Autres', value: otherDestCount, color: '#94a3b8' })
  const methodPie = (payMethods?.items ?? []).map((m, i) => ({ name: m.method, value: Math.round(m.total * 100) / 100, color: PIE_COLORS[i % PIE_COLORS.length] }))

  return (
    <div className="space-y-4">
      <AppHeader title="Rapports" backHref="/gestion/more" />

      {/* Sélecteur période + export */}
      <div className="flex items-center gap-2">
        <Button variant="outline" className="h-11 flex-1 justify-between rounded-xl bg-white" data-testid="reports-period-btn" onClick={() => setShowPeriod(true)}>
          <span>Période : <strong>{activeLabel}</strong></span>
          <ChevronDown className="h-4 w-4 text-slate-400" />
        </Button>
        <Button variant="outline" className="h-11 rounded-xl bg-white" data-testid="reports-export-btn" onClick={() => exportCsv('revenue')} aria-label="Exporter les revenus">
          <Download className="h-4 w-4" /> CSV
        </Button>
      </div>

      {loading && (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        </div>
      )}

      {!loading && (
        <>
          {/* 1. Revenus */}
          <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="reports-revenue">
            <div className="flex items-center justify-between">
              <SectionTitle icon={Wallet}>Revenus</SectionTitle>
              <Button variant="ghost" size="sm" onClick={() => exportCsv('revenue')} aria-label="Export CSV revenus">
                <Download className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <KpiCard title="Total période" value={`${revenue?.total.toLocaleString('en-US') ?? '—'} $`} sub={`moyenne ${revenue?.average.toLocaleString('en-US') ?? '—'} $/mois`} trendPct={revenue?.trendPct} />
              <KpiCard title="Devises" value={revenue?.currencyBreakdown.map((c) => `${c.currency} ${Math.round(c.total).toLocaleString('en-US')}`).join(' · ') || '—'} />
            </div>
            <div className="h-44 w-full" data-testid="reports-revenue-chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revenue?.months ?? []} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} formatter={(v: number) => [`${v.toLocaleString('en-US')} $`, 'Revenus']} />
                  <Bar dataKey="revenue" fill="#0B5FFF" radius={[4, 4, 0, 0]} maxBarSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* 2. Top clients */}
          <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="reports-top-clients">
            <div className="flex items-center justify-between">
              <SectionTitle icon={Users}>Top clients (CA facturé)</SectionTitle>
              <Button variant="ghost" size="sm" onClick={() => exportCsv('top-clients')} aria-label="Export CSV top clients">
                <Download className="h-3.5 w-3.5" />
              </Button>
            </div>
            {(topClients?.items.length ?? 0) === 0 && <p className="py-4 text-center text-xs text-slate-400">Aucune donnée sur la période.</p>}
            <ul className="space-y-2">
              {(topClients?.items ?? []).map((c, i) => (
                <li key={c.clientId} className="rounded-xl bg-slate-50 p-3" data-testid={`report-client-${i}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0B5FFF] text-[10px] font-bold text-white">{i + 1}</span>
                      <span className="truncate text-xs font-semibold text-slate-800">{c.name}</span>
                    </span>
                    <span className="shrink-0 text-xs font-bold text-slate-900">{c.invoiced.toLocaleString('en-US')} $</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-[#0B5FFF]"
                        style={{ width: `${Math.min(100, revenue && revenue.total > 0 ? (c.invoiced / Math.max(...(topClients?.items.map((x) => x.invoiced) ?? [1]))) * 100 : 0)}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      payé {c.paid.toLocaleString('en-US')} $ · {c.recoveryPct}% · {c.shipments} exp.
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {/* 3. Expéditions */}
          <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="reports-shipments">
            <div className="flex items-center justify-between">
              <SectionTitle icon={Container}>Expéditions ({shipments?.total ?? 0})</SectionTitle>
              <Button variant="ghost" size="sm" onClick={() => exportCsv('shipments')} aria-label="Export CSV expéditions">
                <Download className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={shipments?.months ?? []} margin={{ top: 4, right: 4, bottom: 0, left: -28 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                  <Bar dataKey="count" fill="#14b8a6" radius={[4, 4, 0, 0]} maxBarSize={20} name="Expéditions" />
                </BarChart>
              </ResponsiveContainer>
            </div>
            {destPie.length > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="h-44">
                  <p className="mb-1 text-center text-[11px] font-semibold text-slate-500">Destinations</p>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={destPie} dataKey="value" nameKey="name" innerRadius={30} outerRadius={55} paddingAngle={2}>
                        {destPie.map((d) => (
                          <Cell key={d.name} fill={d.color} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-1.5 self-center">
                  {destPie.map((d) => (
                    <li key={d.name} className="flex items-center gap-2 text-xs">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: d.color }} />
                      <span className="flex-1 truncate text-slate-700">{d.name}</span>
                      <span className="font-semibold text-slate-900">{d.value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(shipments?.topCarriers.length ?? 0) > 0 && (
              <p className="text-[11px] text-slate-500">
                Top transporteurs : {shipments?.topCarriers.slice(0, 5).map((c) => `${c.carrier} (${c.count})`).join(' · ')}
              </p>
            )}
          </section>

          {/* 4. Méthodes de paiement */}
          <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="reports-payment-methods">
            <div className="flex items-center justify-between">
              <SectionTitle icon={Wallet}>Méthodes de paiement</SectionTitle>
              <Button variant="ghost" size="sm" onClick={() => exportCsv('payment-methods')} aria-label="Export CSV méthodes">
                <Download className="h-3.5 w-3.5" />
              </Button>
            </div>
            {methodPie.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={methodPie} dataKey="value" nameKey="name" innerRadius={30} outerRadius={55} paddingAngle={2}>
                        {methodPie.map((m) => (
                          <Cell key={m.name} fill={m.color} />
                        ))}
                      </Pie>
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} formatter={(v: number) => `${v.toLocaleString('en-US')} $`} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-1.5 self-center">
                  {(payMethods?.items ?? []).map((m, i) => (
                    <li key={m.method} className="flex items-center gap-2 text-xs">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                      <span className="flex-1 truncate text-slate-700">{m.method}</span>
                      <span className="text-slate-400">{m.count} · </span>
                      <span className="font-semibold text-slate-900">{m.pct}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="py-4 text-center text-xs text-slate-400">Aucun paiement sur la période.</p>
            )}
          </section>
        </>
      )}

      {/* Sheet période */}
      <BottomSheet open={showPeriod} onOpenChange={setShowPeriod} title="Choisir la période">
        <div className="space-y-2 pt-2 pb-6" data-testid="reports-period-sheet">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              onClick={() => {
                setPeriod(p.key)
                setShowPeriod(false)
              }}
              className={`w-full rounded-xl border p-3 text-left text-sm font-semibold ${period === p.key ? 'border-[#0B5FFF] bg-blue-50 text-[#0B5FFF]' : 'border-slate-200 text-slate-700'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </BottomSheet>
    </div>
  )
}
