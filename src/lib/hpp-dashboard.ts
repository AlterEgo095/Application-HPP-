/**
 * Données du tableau de bord staff (Phase 2 §3.4) — partagées entre l'API
 * (/api/gestion/dashboard) et la page RSC (/gestion/dashboard).
 * Retour unique : { kpis, chart, tasks, toProcess, recentRequests, recentShipments }.
 */
import { db } from '@/lib/db'
import { startOfToday, endOfToday } from '@/lib/hpp-followup'

export interface DashboardData {
  kpis: {
    newRequests24h: number
    newRequests: number
    requests24hDelta: number | null
    clientsActive: number
    clientsPending: number
    quotesPending: number
    shipmentsTransit: number
    revenueMonth: number
    revenueDelta: number | null
    overdueTasks: number
    unreadNotifs: number
    // KPI 6-9 (Phase 3)
    quotesAcceptedMonth: number
    quotesAcceptedMonthTotal: number
    conversionRate: number | null
    invoicesUnpaid: number
    invoicesUnpaidTotal: number
    topDebtors: { clientId: string; clientName: string; balance: number }[]
    paymentsMonth: number
    paymentsDelta: number | null
    invoicesIssuedMonth: number
    invoicesIssuedMonthTotal: number
  }
  chart: { day: string; count: number }[]
  revenueChart: { day: string; amount: number }[]
  tasks: {
    overdue: { id: string; title: string; dueAt: string; clientName: string; clientId: string }[]
    overdueCount: number
    today: { id: string; title: string; dueAt: string; clientName: string; clientId: string }[]
    upcomingCount: number
  }
  toProcess: {
    requests: { id: string; reference: string; name: string; service: string; createdAt: string }[]
    quotesSent: { id: string; number: string; clientName: string; sentAt: string | null; daysSince: number | null }[]
    invoicesOverdue: { id: string; number: string | null; clientName: string; total: number; currency: string; dueAt: string | null; daysLate: number }[]
    ordersPending: { id: string; number: string; clientName: string; createdAt: string; daysSince: number }[]
  }
  recentRequests: { id: string; reference: string; name: string; service: string; destination?: string; createdAt: string }[]
  recentShipments: { id: string; number: string; trackingId: string; destination: string; status: string; updatedAt: string }[]
}

/** Volume de demandes par jour sur N jours (graphique §3.4). */
async function requestsChart(days = 30) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - (days - 1))
  const rows = await db.quoteRequest.findMany({
    where: { createdAt: { gte: start } },
    select: { createdAt: true },
  })
  const buckets = new Map<string, number>()
  for (let i = 0; i < days; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    buckets.set(d.toISOString().slice(0, 10), 0)
  }
  for (const r of rows) buckets.set(r.createdAt.toISOString().slice(0, 10), (buckets.get(r.createdAt.toISOString().slice(0, 10)) ?? 0) + 1)
  return [...buckets.entries()].map(([day, count]) => ({ day, count }))
}

export async function getDashboardData(userId: string, isAdmin = false): Promise<DashboardData> {
  const now = new Date()
  const start24h = new Date(now.getTime() - 24 * 3600 * 1000)
  const prev24h = new Date(now.getTime() - 48 * 3600 * 1000)
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const todayStart = startOfToday(now)
  const todayEnd = endOfToday(now)
  const in7d = new Date(now.getTime() + 7 * 86400_000)
  const chartStart = new Date()
  chartStart.setHours(0, 0, 0, 0)
  chartStart.setDate(chartStart.getDate() - 29)

  const [
    newRequests24h, newRequestsPrev24h, newRequests, clientsActive, clientsPending, quotesPending,
    shipmentsTransit, revenueAgg, prevRevenueAgg, unreadNotifs, chart,
    quotesAcceptedMonth, quotesAcceptedMonthAgg, quotesSentMonth,
    invoicesUnpaidAgg, paymentsMonthAgg, prevPaymentsMonthAgg, invoicesIssuedMonth, invoicesIssuedMonthAgg,
    revenueRows, topDebtorRows,
    invoicesOverdueRows, ordersPendingRows,
  ] = await Promise.all([
    db.quoteRequest.count({ where: { createdAt: { gte: start24h } } }),
    db.quoteRequest.count({ where: { createdAt: { gte: prev24h, lt: start24h } } }),
    db.quoteRequest.count({ where: { status: 'NEW' } }),
    db.client.count({ where: { status: 'ACTIVE', archivedAt: null } }),
    db.client.count({ where: { status: 'PENDING', archivedAt: null } }),
    db.quote.count({ where: { status: 'SENT' } }),
    db.shipment.count({ where: { status: { in: ['IN_TRANSIT', 'CUSTOMS', 'COLLECTED'] } } }),
    db.invoice.aggregate({ _sum: { total: true }, where: { status: 'ISSUED', issuedAt: { gte: monthStart } } }),
    db.invoice.aggregate({ _sum: { total: true }, where: { status: 'ISSUED', issuedAt: { gte: prevMonthStart, lt: monthStart } } }),
    db.notification.count({ where: { userId, channel: 'IN_APP', readAt: null } }),
    requestsChart(30),
    // KPI 6 : devis acceptés ce mois (count + montant + taux conversion)
    db.quote.count({ where: { status: 'ACCEPTED', acceptedAt: { gte: monthStart } } }),
    db.quote.aggregate({ _sum: { total: true }, where: { status: 'ACCEPTED', acceptedAt: { gte: monthStart } } }),
    db.quote.count({ where: { sentAt: { gte: monthStart } } }),
    // KPI 7 : factures impayées (ISSUED, amountPaid < total)
    db.invoice.findMany({ where: { status: 'ISSUED' }, select: { total: true, amountPaid: true, clientId: true, client: { select: { name: true } } } }),
    // KPI 8 : paiements reçus ce mois + mois précédent
    db.payment.aggregate({ _sum: { amount: true }, where: { status: 'COMPLETED', paidAt: { gte: monthStart } } }),
    db.payment.aggregate({ _sum: { amount: true }, where: { status: 'COMPLETED', paidAt: { gte: prevMonthStart, lt: monthStart } } }),
    // KPI 9 : factures émises ce mois
    db.invoice.count({ where: { status: 'ISSUED', issuedAt: { gte: monthStart } } }),
    db.invoice.aggregate({ _sum: { total: true }, where: { status: 'ISSUED', issuedAt: { gte: monthStart } } }),
    // 2e série chart : revenus (paiements) par jour 30 j
    db.payment.findMany({ where: { status: 'COMPLETED', paidAt: { gte: chartStart } }, select: { paidAt: true, amount: true } }),
    // Top 5 débiteurs
    db.invoice.findMany({ where: { status: 'ISSUED' }, select: { total: true, amountPaid: true, clientId: true, client: { select: { id: true, name: true } } } }),
    // À traiter : factures en retard > 30 j
    db.invoice.findMany({
      where: { status: 'ISSUED', dueAt: { lt: new Date(now.getTime() - 30 * 86400_000) } },
      orderBy: { dueAt: 'asc' }, take: 5,
      select: { id: true, number: true, total: true, currency: true, dueAt: true, client: { select: { name: true } } },
    }),
    // À traiter : commandes PENDING > 3 j
    db.order.findMany({
      where: { status: 'PENDING', createdAt: { lt: new Date(now.getTime() - 3 * 86400_000) } },
      orderBy: { createdAt: 'asc' }, take: 5,
      select: { id: true, number: true, createdAt: true, client: { select: { name: true } } },
    }),
  ])

  // Tâches : assignées à l'utilisateur (ADMIN voit tout).
  const taskWhere = isAdmin ? {} : { assigneeId: userId }
  const [overdueRows, overdueCount, todayRows, upcomingCount] = await Promise.all([
    db.followUp.findMany({
      where: { ...taskWhere, status: 'PENDING', dueAt: { lt: todayStart } },
      orderBy: { dueAt: 'asc' }, take: 5,
      select: { id: true, title: true, dueAt: true, client: { select: { id: true, name: true } } },
    }),
    db.followUp.count({ where: { ...taskWhere, status: 'PENDING', dueAt: { lt: todayStart } } }),
    db.followUp.findMany({
      where: { ...taskWhere, status: 'PENDING', dueAt: { gte: todayStart, lte: todayEnd } },
      orderBy: { dueAt: 'asc' }, take: 5,
      select: { id: true, title: true, dueAt: true, client: { select: { id: true, name: true } } },
    }),
    db.followUp.count({ where: { ...taskWhere, status: 'PENDING', dueAt: { gt: todayEnd, lte: in7d } } }),
  ])

  const [recentRequests, quotesSentRaw, recentShipments] = await Promise.all([
    db.quoteRequest.findMany({
      where: { status: 'NEW' }, orderBy: { createdAt: 'desc' }, take: 5,
      select: { id: true, reference: true, name: true, service: true, destination: true, createdAt: true },
    }),
    db.quote.findMany({
      where: { status: 'SENT', sentAt: { lt: new Date(now.getTime() - 3 * 86400_000) } },
      orderBy: { sentAt: 'desc' }, take: 5,
      select: { id: true, number: true, sentAt: true, client: { select: { name: true } } },
    }),
    db.shipment.findMany({
      orderBy: { updatedAt: 'desc' }, take: 5,
      select: { id: true, number: true, trackingId: true, destination: true, status: true, updatedAt: true },
    }),
  ])

  const prevRevenue = prevRevenueAgg._sum.total ?? 0
  const revenue = revenueAgg._sum.total ?? 0

  // Impayés : somme (total - amountPaid) des ISSUED
  const unpaidRows = invoicesUnpaidAgg.filter((i) => i.amountPaid < i.total)
  const invoicesUnpaidTotal = unpaidRows.reduce((s, i) => s + (i.total - i.amountPaid), 0)
  // Top débiteurs (agrégé par client)
  const debtByClient = new Map<string, { clientName: string; balance: number }>()
  for (const i of topDebtorRows) {
    if (i.amountPaid >= i.total) continue
    const prev = debtByClient.get(i.client.id) ?? { clientName: i.client.name, balance: 0 }
    prev.balance += i.total - i.amountPaid
    debtByClient.set(i.client.id, prev)
  }
  const topDebtors = [...debtByClient.entries()]
    .map(([clientId, v]) => ({ clientId, clientName: v.clientName, balance: Math.round(v.balance * 100) / 100 }))
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 5)
  // Revenus par jour (2e série)
  const revBuckets = new Map<string, number>()
  for (let i = 0; i < 30; i++) {
    const d = new Date(chartStart)
    d.setDate(chartStart.getDate() + i)
    revBuckets.set(d.toISOString().slice(0, 10), 0)
  }
  for (const r of revenueRows) revBuckets.set(r.paidAt.toISOString().slice(0, 10), (revBuckets.get(r.paidAt.toISOString().slice(0, 10)) ?? 0) + r.amount)

  const paymentsMonth = paymentsMonthAgg._sum.amount ?? 0
  const prevPayments = prevPaymentsMonthAgg._sum.amount ?? 0

  return {
    kpis: {
      newRequests24h,
      newRequests,
      requests24hDelta: newRequestsPrev24h > 0 ? Math.round(((newRequests24h - newRequestsPrev24h) / newRequestsPrev24h) * 100) : null,
      clientsActive,
      clientsPending,
      quotesPending,
      shipmentsTransit,
      revenueMonth: revenue,
      revenueDelta: prevRevenue > 0 ? Math.round(((revenue - prevRevenue) / prevRevenue) * 100) : null,
      overdueTasks: overdueCount,
      unreadNotifs,
      quotesAcceptedMonth,
      quotesAcceptedMonthTotal: quotesAcceptedMonthAgg._sum.total ?? 0,
      conversionRate: quotesSentMonth > 0 ? Math.round((quotesAcceptedMonth / quotesSentMonth) * 100) : null,
      invoicesUnpaid: unpaidRows.length,
      invoicesUnpaidTotal: Math.round(invoicesUnpaidTotal * 100) / 100,
      topDebtors,
      paymentsMonth,
      paymentsDelta: prevPayments > 0 ? Math.round(((paymentsMonth - prevPayments) / prevPayments) * 100) : null,
      invoicesIssuedMonth,
      invoicesIssuedMonthTotal: invoicesIssuedMonthAgg._sum.total ?? 0,
    },
    chart,
    revenueChart: [...revBuckets.entries()].map(([day, amount]) => ({ day, amount: Math.round(amount * 100) / 100 })),
    tasks: {
      overdue: overdueRows.map((t) => ({
        id: t.id, title: t.title, dueAt: t.dueAt.toISOString(), clientName: t.client.name, clientId: t.client.id,
      })),
      overdueCount,
      today: todayRows.map((t) => ({
        id: t.id, title: t.title, dueAt: t.dueAt.toISOString(), clientName: t.client.name, clientId: t.client.id,
      })),
      upcomingCount,
    },
    toProcess: {
      requests: recentRequests.map((r) => ({
        id: r.id, reference: r.reference, name: r.name, service: r.service, createdAt: r.createdAt.toISOString(),
      })),
      quotesSent: quotesSentRaw.map((q) => ({
        id: q.id, number: q.number, clientName: q.client.name,
        sentAt: q.sentAt?.toISOString() ?? null,
        daysSince: q.sentAt ? Math.floor((now.getTime() - q.sentAt.getTime()) / 86400_000) : null,
      })),
      invoicesOverdue: invoicesOverdueRows.map((i) => ({
        id: i.id, number: i.number, clientName: i.client.name, total: i.total, currency: i.currency,
        dueAt: i.dueAt?.toISOString() ?? null,
        daysLate: i.dueAt ? Math.floor((now.getTime() - i.dueAt.getTime()) / 86400_000) : 0,
      })),
      ordersPending: ordersPendingRows.map((o) => ({
        id: o.id, number: o.number, clientName: o.client.name, createdAt: o.createdAt.toISOString(),
        daysSince: Math.floor((now.getTime() - o.createdAt.getTime()) / 86400_000),
      })),
    },
    recentRequests: recentRequests.map((r) => ({
      id: r.id, reference: r.reference, name: r.name, service: r.service,
      destination: r.destination ?? undefined, createdAt: r.createdAt.toISOString(),
    })),
    recentShipments: recentShipments.map((s) => ({ ...s, updatedAt: s.updatedAt.toISOString() })),
  }
}
