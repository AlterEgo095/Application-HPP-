/** Mon portefeuille (Phase 2 §3.5) — KPIs + leads à approuver + clients actifs + tâches en retard. */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { lastActivityMap } from '@/lib/hpp-client-filters'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  const isStaffAdmin = g.session.role === 'ADMIN'
  const scope = isStaffAdmin ? {} : { assignedToUserId: g.session.sub }

  const [portfolioCount, overdueCount, pendingLeads, activeClientsRaw, myOverdue] = await Promise.all([
    db.client.count({ where: { archivedAt: null, ...scope } }),
    db.followUp.count({ where: { status: 'PENDING', dueAt: { lt: new Date() }, ...(isStaffAdmin ? {} : { assigneeId: g.session.sub }) } }),
    db.client.findMany({
      where: { status: 'PENDING', archivedAt: null, ...scope },
      orderBy: { createdAt: 'desc' }, take: 10,
      select: { id: true, name: true, email: true, phone: true, createdAt: true },
    }),
    db.client.findMany({
      where: { status: 'ACTIVE', archivedAt: null, ...scope },
      orderBy: { createdAt: 'desc' }, take: 50,
      select: {
        id: true, name: true, email: true, phone: true, status: true, createdAt: true, updatedAt: true, assignedToUserId: true,
        tags: { select: { tag: true, color: true }, orderBy: { createdAt: 'asc' } },
      },
    }),
    db.followUp.findMany({
      where: { status: 'PENDING', dueAt: { lt: new Date() }, ...(isStaffAdmin ? {} : { assigneeId: g.session.sub }) },
      orderBy: { dueAt: 'asc' }, take: 5,
      select: { id: true, title: true, dueAt: true, client: { select: { id: true, name: true } } },
    }),
  ])

  const ids = activeClientsRaw.map((c) => c.id)
  const activity = await lastActivityMap(ids)
  const activeClients = [...activeClientsRaw]
    .sort((a, b) => (activity.get(b.id)?.getTime() ?? b.updatedAt.getTime()) - (activity.get(a.id)?.getTime() ?? a.updatedAt.getTime()))
    .slice(0, 20)
    .map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      status: c.status,
      createdAt: c.createdAt.toISOString(),
      lastActivityAt: (activity.get(c.id) ?? c.updatedAt).toISOString(),
      tags: c.tags,
    }))

  return NextResponse.json({
    kpis: {
      portfolioCount,
      overdueCount,
      pendingLeads: pendingLeads.length,
    },
    leadsToApprove: pendingLeads.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })),
    activeClients,
    overdueTasks: myOverdue.map((t) => ({
      id: t.id, title: t.title, dueAt: t.dueAt.toISOString(), clientName: t.client.name, clientId: t.client.id,
    })),
  })
}
