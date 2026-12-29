/** Portail : commandes du client (scope strict, lecture seule — pas de création côté client). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const url = new URL(req.url)
    const page = Math.max(1, Number(url.searchParams.get('page') ?? 1) || 1)
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 20) || 20))
    const status = url.searchParams.get('status') ?? undefined
    const where = { clientId: g.session.clientId, ...(status ? { status } : {}) }
    const [items, total] = await Promise.all([
      db.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, number: true, status: true, currency: true, total: true,
          createdAt: true, confirmedAt: true, deliveredAt: true,
          quote: { select: { id: true, number: true } },
          _count: { select: { invoices: true, payments: true } },
        },
      }),
      db.order.count({ where }),
    ])
    return NextResponse.json({ items, total, nextCursor: (page - 1) * limit + items.length < total ? page * limit : null })
  } catch (e) {
    return errorResponse(e)
  }
}
