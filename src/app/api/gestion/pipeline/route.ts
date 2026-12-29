/** Pipeline kanban (Phase 2 §3.3) : GET groupé par colonne + filtres (source/date/assigné/doublons). */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { PIPELINE_COLUMNS } from '@/lib/hpp-pipeline-transitions'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const sp = req.nextUrl.searchParams
  const source = sp.get('source') ?? undefined
  const dateRange = sp.get('dateRange') ?? undefined
  const duplicatesOnly = sp.get('duplicatesOnly') === '1'

  const where: Record<string, unknown> = {}
  if (source) where.source = source
  if (duplicatesOnly) where.duplicateOfId = { not: null }
  if (dateRange === '7d' || dateRange === '30d' || dateRange === '90d') {
    const days = dateRange === '7d' ? 7 : dateRange === '30d' ? 30 : 90
    where.createdAt = { gte: new Date(Date.now() - days * 86400_000) }
  }

  const rows = await db.quoteRequest.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 300,
    select: {
      id: true, reference: true, name: true, contact: true, email: true, service: true, status: true,
      source: true, origin: true, destination: true, duplicateOfId: true, convertedClientId: true,
      convertedAt: true, createdAt: true,
    },
  })

  const columns = PIPELINE_COLUMNS.map((status) => ({
    status,
    items: rows.filter((r) => r.status === status).map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      convertedAt: r.convertedAt?.toISOString() ?? null,
    })),
    count: rows.filter((r) => r.status === status).length,
  }))
  return NextResponse.json({ columns, total: rows.length })
}
