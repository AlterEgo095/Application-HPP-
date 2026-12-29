/** Toutes mes tâches (Phase 2 §3.8 /gestion/followups) — filtres assignée/statut/période. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { sortFollowUps, endOfToday } from '@/lib/hpp-followup'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const sp = req.nextUrl.searchParams
  const scope = sp.get('assignee') ?? 'me' // me | all (ADMIN)
  const status = sp.get('status') ?? undefined
  const range = sp.get('range') ?? undefined // overdue | today | upcoming7 | done
  const clientId = sp.get('clientId') ?? undefined

  const where: Record<string, unknown> = {}
  if (scope !== 'all' || g.session.role !== 'ADMIN') where.assigneeId = g.session.sub
  if (status) where.status = status
  if (clientId) where.clientId = clientId
  if (range === 'overdue') { where.status = 'PENDING'; where.dueAt = { lt: new Date() } }
  else if (range === 'today') { where.status = 'PENDING'; where.dueAt = { gte: new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()), lte: endOfToday() } }
  else if (range === 'upcoming7') { where.status = 'PENDING'; where.dueAt = { gt: endOfToday(), lte: new Date(Date.now() + 7 * 86400_000) } }
  else if (range === 'done') where.status = 'DONE'

  const rows = await db.followUp.findMany({
    where,
    orderBy: { dueAt: 'asc' },
    take: 200,
    select: {
      id: true, title: true, description: true, dueAt: true, status: true, completedAt: true, clientId: true,
      assignee: { select: { id: true, name: true } },
      client: { select: { id: true, name: true, email: true } },
      createdAt: true,
    },
  })
  const items = sortFollowUps(rows).map((f) => ({
    ...f,
    dueAt: f.dueAt.toISOString(),
    createdAt: f.createdAt.toISOString(),
    completedAt: f.completedAt?.toISOString() ?? null,
  }))
  return NextResponse.json({ items })
}
