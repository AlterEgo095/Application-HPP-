/**
 * Filtres de liste clients (Phase 2 §3.1) — partagés entre l'API liste
 * et l'export CSV (l'export respecte exactement la vue filtrée).
 * lastActivityAt : max(createdAt|updatedAt) sur les sources d'activité du client.
 */
import { db, Prisma } from '@/lib/db'

export interface ClientListParams {
  page: number
  limit: number
  search?: string
  status?: string
  assignedTo?: string // 'me' | userId | 'none'
  me: string // id session user
  tags: string[]
  overdueOnly: boolean
  dateRange?: '7d' | '30d' | '90d'
  sort: 'activity' | 'name' | 'createdAt' | 'status' | 'overdue'
}

export function parseClientListParams(sp: URLSearchParams, me: string): ClientListParams {
  const limitRaw = parseInt(sp.get('limit') ?? '20', 10)
  const pageRaw = parseInt(sp.get('page') ?? '1', 10)
  const sortRaw = sp.get('sort') ?? 'activity'
  const sort: ClientListParams['sort'] = ['activity', 'name', 'createdAt', 'status', 'overdue'].includes(sortRaw)
    ? (sortRaw as ClientListParams['sort'])
    : 'activity'
  return {
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1,
    limit: Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 20, 5), 50),
    search: sp.get('search')?.trim() || undefined,
    status: sp.get('status') || undefined,
    assignedTo: sp.get('assignedTo') || undefined,
    me,
    tags: (sp.get('tags') ?? '').split(',').map((t) => t.trim()).filter(Boolean),
    overdueOnly: sp.get('overdue') === '1',
    dateRange: (['7d', '30d', '90d'] as const).includes(sp.get('dateRange') as '7d') ? (sp.get('dateRange') as '7d') : undefined,
    sort,
  }
}

export function buildClientWhere(p: ClientListParams) {
  const now = new Date()
  const where: Record<string, unknown> = {}
  if (p.status && p.status !== 'ALL') where.status = p.status
  if (p.assignedTo === 'me') where.assignedToUserId = p.me
  else if (p.assignedTo === 'none') where.assignedToUserId = null
  else if (p.assignedTo) where.assignedToUserId = p.assignedTo
  if (p.tags.length > 0) where.tags = { some: { tag: { in: p.tags } } }
  if (p.overdueOnly) where.followUps = { some: { status: 'PENDING', dueAt: { lt: now } } }
  if (p.dateRange) {
    const days = p.dateRange === '7d' ? 7 : p.dateRange === '30d' ? 30 : 90
    where.createdAt = { gte: new Date(now.getTime() - days * 86400_000) }
  }
  if (p.search) {
    const s = p.search
    where.OR = [
      { name: { contains: s } },
      { email: { contains: s } },
      { phone: { contains: s } },
      { company: { contains: s } },
      { tags: { some: { tag: { contains: s } } } },
    ]
  }
  return where
}

/** Map clientId → dernière activité (notes/tâches/demandes/devis/colis). */
export async function lastActivityMap(clientIds: string[]): Promise<Map<string, Date>> {
  const map = new Map<string, Date>()
  if (clientIds.length === 0) return map
  const ids = Prisma.join(clientIds.map((id) => id.replace(/'/g, "''")))
  const rows = await db.$queryRaw<{ clientId: string; at: bigint }[]>(
    Prisma.sql`
      SELECT clientId, MAX(at) as at FROM (
        SELECT "clientId", "createdAt" as at FROM "ClientNote" WHERE "clientId" IN (${ids}) AND "archivedAt" IS NULL
        UNION ALL SELECT "clientId", "dueAt" as at FROM "FollowUp" WHERE "clientId" IN (${ids})
        UNION ALL SELECT "convertedClientId" as "clientId", "createdAt" as at FROM "QuoteRequest" WHERE "convertedClientId" IN (${ids})
        UNION ALL SELECT "clientId", "createdAt" as at FROM "Quote" WHERE "clientId" IN (${ids})
        UNION ALL SELECT "clientId", "updatedAt" as at FROM "Shipment" WHERE "clientId" IN (${ids})
      ) GROUP BY clientId
    `,
  )
  // Prisma/SQLite stocke les DateTime en INTEGER ms → MAX() renvoie BigInt.
  for (const r of rows) map.set(r.clientId, new Date(Number(r.at)))
  return map
}

/** Map clientId → count de tâches en retard (PENDING, dueAt < now). */
export async function overdueCountsMap(clientIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>()
  if (clientIds.length === 0) return map
  const rows = await db.followUp.groupBy({
    by: ['clientId'],
    where: { clientId: { in: clientIds }, status: 'PENDING', dueAt: { lt: new Date() } },
    _count: { _all: true },
  })
  for (const r of rows) map.set(r.clientId, r._count._all)
  return map
}

/** Écart en jours (pour affichage "il y a 3j"). */
export function daysAgo(d: Date, now = new Date()): number {
  return Math.floor((now.getTime() - d.getTime()) / 86400_000)
}

export interface ClientListItem {
  id: string
  name: string
  email?: string | null
  phone?: string | null
  company?: string | null
  status: string
  source: string
  createdAt: string
  lastActivityAt: string
  daysSinceActivity: number
  overdueTasks: number
  pinnedNotes: number
  assignedToUserId: string | null
  assignedToName?: string | null
  tags: { tag: string; color: string }[]
}

/** Liste paginée complète avec enrichissements (tags, activité, overdue, pin). */
export async function listClients(p: ClientListParams): Promise<{ items: ClientListItem[]; total: number; hasMore: boolean }> {
  const where = buildClientWhere(p)
  const orderBy = p.sort === 'name' ? { name: 'asc' as const } : p.sort === 'createdAt' ? { createdAt: 'desc' as const } : { createdAt: 'desc' as const }
  const [rows, total] = await Promise.all([
    db.client.findMany({
      where: { ...where, ...{ archivedAt: p.status === 'ARCHIVED' ? { not: null } : null } },
      orderBy,
      skip: (p.page - 1) * p.limit,
      take: p.limit + 1,
      select: {
        id: true, name: true, email: true, phone: true, company: true, status: true, source: true,
        createdAt: true, updatedAt: true, assignedToUserId: true,
        assignee: { select: { name: true } },
        tags: { select: { tag: true, color: true }, orderBy: { createdAt: 'asc' } },
        _count: { select: { crmNotes: { where: { pinned: true, archivedAt: null } } } },
      },
    }),
    db.client.count({ where }),
  ])
  const hasMore = rows.length > p.limit
  const page = rows.slice(0, p.limit)
  const ids = page.map((r) => r.id)
  const [activity, overdue] = await Promise.all([lastActivityMap(ids), overdueCountsMap(ids)])

  let items: ClientListItem[] = page.map((r) => {
    const last = activity.get(r.id) ?? null
    return {
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      company: r.company,
      status: r.status,
      source: r.source,
      createdAt: r.createdAt.toISOString(),
      lastActivityAt: last ? last.toISOString() : r.updatedAt.toISOString(),
      daysSinceActivity: last ? daysAgo(last) : 0,
      overdueTasks: overdue.get(r.id) ?? 0,
      pinnedNotes: r._count.crmNotes,
      assignedToUserId: r.assignedToUserId,
      assignedToName: r.assignee?.name ?? null,
      tags: r.tags.slice(0, 2),
    }
  })

  // Tri "activity" ou "overdue" calculés hors SQL
  if (p.sort === 'activity') items.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
  if (p.sort === 'overdue') items.sort((a, b) => b.overdueTasks - a.overdueTasks)

  return { items, total, hasMore }
}
