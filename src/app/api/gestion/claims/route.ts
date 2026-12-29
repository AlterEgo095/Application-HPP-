/** Staff : toutes les réclamations (filtres statut/client/type) — RBAC ADMIN/COMMERCIAL/OPERATIONS. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const status = sp.get('status') ?? undefined
    const clientId = sp.get('clientId') ?? undefined
    const page = Math.max(1, Number(sp.get('page') ?? 1) || 1)
    const limit = Math.min(50, Math.max(1, Number(sp.get('limit') ?? 20) || 20))

    const where = {
      ...(status && status !== 'ALL' ? { status } : {}),
      ...(clientId ? { clientId } : {}),
    }
    const [items, total] = await Promise.all([
      db.claim.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          client: { select: { id: true, name: true } },
          shipment: { select: { number: true } },
        },
      }),
      db.claim.count({ where }),
    ])
    return NextResponse.json({ items, total, page, limit })
  } catch (e) {
    return errorResponse(e)
  }
}
