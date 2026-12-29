/** Timeline unifiée paginée (Phase 2 §3.2 onglet 1). */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { getClientTimeline } from '@/lib/hpp-timeline'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const client = await db.client.findUnique({ where: { id }, select: { id: true } })
  if (!client) return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '20', 10) || 20, 50)
  const beforeRaw = req.nextUrl.searchParams.get('before')
  const before = beforeRaw ? new Date(beforeRaw) : undefined
  if (before && Number.isNaN(before.getTime())) return NextResponse.json({ error: 'Curseur invalide' }, { status: 400 })
  const events = await getClientTimeline(id, before, limit)
  const nextBefore = events.length === limit ? events[events.length - 1].at : null
  return NextResponse.json({ items: events, nextBefore })
}
