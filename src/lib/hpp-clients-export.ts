/** Export CSV clients (Phase 2 §3.1) — builder partagé liste filtrée / sélection. */
import { db } from '@/lib/db'
import { csvBuild, exportFileName } from '@/lib/hpp-csv'
import { lastActivityMap, overdueCountsMap } from '@/lib/hpp-client-filters'

export const CSV_HEADER = ['id', 'nom', 'email', 'phone', 'status', 'assignedTo', 'tags', 'createdAt', 'lastActivityAt', 'tasksOverdue']

export async function buildClientsCsv(clientIds?: string[], where?: Record<string, unknown>): Promise<{ csv: string; fileName: string; rowCount: number }> {
  const rows = await db.client.findMany({
    where: clientIds ? { id: { in: clientIds } } : where,
    orderBy: { createdAt: 'desc' },
    take: 1000,
    select: {
      id: true, name: true, email: true, phone: true, status: true, createdAt: true, updatedAt: true, assignedToUserId: true,
      assignee: { select: { name: true } },
      tags: { select: { tag: true } },
    },
  })
  const ids = rows.map((r) => r.id)
  const [activity, overdue] = await Promise.all([lastActivityMap(ids), overdueCountsMap(ids)])
  const data = rows.map((r) => {
    const last = activity.get(r.id)
    return [
      r.id,
      r.name,
      r.email ?? '',
      r.phone ?? '',
      r.status,
      r.assignee?.name ?? '',
      r.tags.map((t) => t.tag).join('|'),
      r.createdAt.toISOString(),
      (last ?? r.updatedAt).toISOString(),
      overdue.get(r.id) ?? 0,
    ]
  })
  return {
    csv: csvBuild(CSV_HEADER, data),
    fileName: exportFileName('clients'),
    rowCount: data.length,
  }
}
