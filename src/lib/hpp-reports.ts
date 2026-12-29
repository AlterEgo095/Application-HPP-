/**
 * Phase 7.5 GAP-ADMIN-4 — Rapports & analytics (ADMIN + COMMERCIAL).
 * 4 rapports : revenus mensuels, top clients, expéditions (volume/destinations/
 * transporteurs), méthodes de paiement. Périodes : 3m/6m/12m/all/custom.
 * Agrégations SQL (SQLite : groupBy Prisma + fetch brut pour les séries).
 */
import { db } from '@/lib/db'

export type Period = '3m' | '6m' | '12m' | 'all' | 'custom'

export interface PeriodRange {
  dateFrom: Date | null
  dateTo: Date
}

/** Calcule la fenêtre de la période (custom : dateFrom/dateTo ISO fournis). */
export function resolvePeriod(period: Period, dateFrom?: string, dateTo?: string): PeriodRange {
  const now = new Date()
  const end = dateTo ? new Date(dateTo) : now
  if (period === 'custom' && dateFrom) {
    return { dateFrom: new Date(dateFrom), dateTo: end }
  }
  if (period === 'all') return { dateFrom: null, dateTo: end }
  const months = period === '3m' ? 3 : period === '6m' ? 6 : 12
  const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months + 1, 1))
  return { dateFrom: d, dateTo: end }
}

const MONTHS_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
function monthLabel(key: string): string {
  const [, m] = key.split('-')
  return MONTHS_FR[Number(m) - 1]
}

/** Liste des mois de la fenêtre (pour séries complètes sans trous). */
function monthKeysBetween(from: Date, to: Date): string[] {
  const keys: string[] = []
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1))
  while (d <= to) {
    keys.push(monthKey(d))
    d.setUTCMonth(d.getUTCMonth() + 1)
  }
  return keys
}

// ---------- 1. Revenus (Payment COMPLETED) ----------

export interface RevenueReport {
  months: { month: string; label: string; revenue: number; payments: number }[]
  total: number
  average: number
  trendPct: number // variation dernier mois vs précédent (%), null-safe
  currencyBreakdown: { currency: string; total: number }[]
}

export async function revenueReport(range: PeriodRange): Promise<RevenueReport> {
  const where = {
    status: 'COMPLETED',
    ...(range.dateFrom ? { paidAt: { gte: range.dateFrom, lte: range.dateTo } } : { paidAt: { lte: range.dateTo } }),
  }
  const payments = await db.payment.findMany({
    where,
    select: { amount: true, currency: true, paidAt: true },
  })

  const keys = range.dateFrom ? monthKeysBetween(range.dateFrom, range.dateTo) : []
  const byMonth = new Map<string, { revenue: number; count: number }>()
  for (const p of payments) {
    const k = monthKey(p.paidAt)
    const cur = byMonth.get(k) ?? { revenue: 0, count: 0 }
    cur.revenue += p.amount
    cur.count += 1
    byMonth.set(k, cur)
  }
  const sourceKeys = keys.length > 0 ? keys : [...byMonth.keys()].sort()
  const months = sourceKeys.map((k) => ({
    month: k,
    label: monthLabel(k),
    revenue: Math.round((byMonth.get(k)?.revenue ?? 0) * 100) / 100,
    payments: byMonth.get(k)?.count ?? 0,
  }))

  const total = payments.reduce((s, p) => s + p.amount, 0)
  const average = months.length > 0 ? total / months.length : 0
  const lastTwo = months.filter((m) => m.payments > 0 || months.indexOf(m) >= months.length - 2).slice(-2)
  const trendPct =
    lastTwo.length === 2 && lastTwo[0].revenue > 0
      ? Math.round(((lastTwo[1].revenue - lastTwo[0].revenue) / lastTwo[0].revenue) * 1000) / 10
      : 0

  const byCurrency = new Map<string, number>()
  for (const p of payments) byCurrency.set(p.currency, (byCurrency.get(p.currency) ?? 0) + p.amount)

  return {
    months,
    total: Math.round(total * 100) / 100,
    average: Math.round(average * 100) / 100,
    trendPct,
    currencyBreakdown: [...byCurrency.entries()].map(([currency, t]) => ({ currency, total: Math.round(t * 100) / 100 })).sort((a, b) => b.total - a.total),
  }
}

// ---------- 2. Top clients par CA ----------

export interface TopClientsReport {
  items: {
    clientId: string
    name: string
    invoiced: number
    paid: number
    recoveryPct: number // % recouvrement paid/invoiced
    shipments: number
  }[]
  limit: number
}

export async function topClientsReport(range: PeriodRange, limit = 10): Promise<TopClientsReport> {
  const dateFilter = range.dateFrom ? { createdAt: { gte: range.dateFrom, lte: range.dateTo } } : { createdAt: { lte: range.dateTo } }

  const invoices = await db.invoice.findMany({
    where: { status: { not: 'VOID' }, ...dateFilter },
    select: { clientId: true, total: true },
  })
  const payments = await db.payment.findMany({
    where: { status: 'COMPLETED', ...(range.dateFrom ? { paidAt: { gte: range.dateFrom, lte: range.dateTo } } : { paidAt: { lte: range.dateTo } }) },
    select: { clientId: true, amount: true },
  })
  const shipments = await db.shipment.findMany({
    where: { status: { not: 'CANCELLED' }, ...dateFilter },
    select: { clientId: true },
  })

  const invoicedBy = new Map<string, number>()
  for (const i of invoices) invoicedBy.set(i.clientId, (invoicedBy.get(i.clientId) ?? 0) + i.total)
  const paidBy = new Map<string, number>()
  for (const p of payments) paidBy.set(p.clientId, (paidBy.get(p.clientId) ?? 0) + p.amount)
  const shipmentsBy = new Map<string, number>()
  for (const s of shipments) shipmentsBy.set(s.clientId, (shipmentsBy.get(s.clientId) ?? 0) + 1)

  const clientIds = new Set([...invoicedBy.keys(), ...paidBy.keys()])
  const clients = await db.client.findMany({
    where: { id: { in: [...clientIds] } },
    select: { id: true, name: true },
  })
  const nameById = new Map(clients.map((c) => [c.id, c.name]))

  const items = [...clientIds]
    .map((id) => {
      const invoiced = invoicedBy.get(id) ?? 0
      const paid = paidBy.get(id) ?? 0
      return {
        clientId: id,
        name: nameById.get(id) ?? `Client ${id.slice(0, 6)}`,
        invoiced: Math.round(invoiced * 100) / 100,
        paid: Math.round(paid * 100) / 100,
        recoveryPct: invoiced > 0 ? Math.round((paid / invoiced) * 100) : paid > 0 ? 100 : 0,
        shipments: shipmentsBy.get(id) ?? 0,
      }
    })
    .sort((a, b) => b.invoiced - a.invoiced)
    .slice(0, limit)

  return { items, limit }
}

// ---------- 3. Expéditions ----------

export interface ShipmentsReport {
  months: { month: string; label: string; count: number }[]
  total: number
  topDestinations: { destination: string; count: number }[]
  topCarriers: { carrier: string; count: number }[]
  byMode: { mode: string; count: number }[]
}

export async function shipmentsReport(range: PeriodRange): Promise<ShipmentsReport> {
  const where = {
    status: { not: 'CANCELLED' },
    ...(range.dateFrom ? { createdAt: { gte: range.dateFrom, lte: range.dateTo } } : { createdAt: { lte: range.dateTo } }),
  }
  const shipments = await db.shipment.findMany({
    where,
    select: { createdAt: true, destination: true, carrier: true, mode: true },
  })

  const keys = range.dateFrom ? monthKeysBetween(range.dateFrom, range.dateTo) : []
  const byMonth = new Map<string, number>()
  const dest = new Map<string, number>()
  const carriers = new Map<string, number>()
  const modes = new Map<string, number>()
  for (const s of shipments) {
    const k = monthKey(s.createdAt)
    byMonth.set(k, (byMonth.get(k) ?? 0) + 1)
    const d = (s.destination ?? 'Inconnu').trim()
    dest.set(d, (dest.get(d) ?? 0) + 1)
    if (s.carrier) carriers.set(s.carrier, (carriers.get(s.carrier) ?? 0) + 1)
    modes.set(s.mode, (modes.get(s.mode) ?? 0) + 1)
  }
  const sourceKeys = keys.length > 0 ? keys : [...byMonth.keys()].sort()

  return {
    months: sourceKeys.map((k) => ({ month: k, label: monthLabel(k), count: byMonth.get(k) ?? 0 })),
    total: shipments.length,
    topDestinations: [...dest.entries()].map(([destination, count]) => ({ destination, count })).sort((a, b) => b.count - a.count),
    topCarriers: [...carriers.entries()].map(([carrier, count]) => ({ carrier, count })).sort((a, b) => b.count - a.count).slice(0, 10),
    byMode: [...modes.entries()].map(([mode, count]) => ({ mode, count })).sort((a, b) => b.count - a.count),
  }
}

// ---------- 4. Méthodes de paiement ----------

export interface PaymentMethodsReport {
  items: { method: string; count: number; total: number; pct: number }[]
  total: number
}

const METHOD_LABELS: Record<string, string> = {
  M_PESA: 'M-Pesa',
  ORANGE: 'Orange Money',
  AIRTEL: 'Airtel Money',
  VIREMENT: 'Virement',
  CASH: 'Espèces',
  AUTRE: 'Autre',
}

export async function paymentMethodsReport(range: PeriodRange): Promise<PaymentMethodsReport> {
  const payments = await db.payment.findMany({
    where: { status: 'COMPLETED', ...(range.dateFrom ? { paidAt: { gte: range.dateFrom, lte: range.dateTo } } : { paidAt: { lte: range.dateTo } }) },
    select: { method: true, amount: true },
  })
  const byMethod = new Map<string, { count: number; total: number }>()
  for (const p of payments) {
    const cur = byMethod.get(p.method) ?? { count: 0, total: 0 }
    cur.count += 1
    cur.total += p.amount
    byMethod.set(p.method, cur)
  }
  const total = payments.reduce((s, p) => s + p.amount, 0)
  return {
    items: [...byMethod.entries()]
      .map(([method, v]) => ({
        method: METHOD_LABELS[method] ?? method,
        count: v.count,
        total: Math.round(v.total * 100) / 100,
        pct: total > 0 ? Math.round((v.total / total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.total - a.total),
    total: Math.round(total * 100) / 100,
  }
}
