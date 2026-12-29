/** Historique des fusions d'un client (Phase 2 §3.9). */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const items = await db.clientMergeLog.findMany({
    where: { OR: [{ primaryClientId: id }, { secondaryClientId: id }] },
    orderBy: { mergedAt: 'desc' },
    take: 50,
    select: {
      id: true, primaryClientId: true, secondaryClientId: true, mergedAt: true, migratedCounts: true, reason: true,
      merger: { select: { id: true, name: true } },
      primaryClient: { select: { name: true } },
      secondaryClient: { select: { name: true } },
    },
  })
  return NextResponse.json({
    items: items.map((i) => ({
      ...i,
      mergedAt: i.mergedAt.toISOString(),
      migratedCounts: JSON.parse(i.migratedCounts) as Record<string, number>,
    })),
  })
}
