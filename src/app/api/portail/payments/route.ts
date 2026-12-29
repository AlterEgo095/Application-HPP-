/** Portail : paiements du client (lecture seule — enregistrés par HPP). */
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
    const where = { clientId: g.session.clientId, status: 'COMPLETED' }
    const [items, total] = await Promise.all([
      db.payment.findMany({
        where,
        orderBy: { paidAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, reference: true, amount: true, currency: true, method: true,
          paidAt: true, notes: true,
          invoice: { select: { id: true, number: true } },
          order: { select: { id: true, number: true } },
        },
      }),
      db.payment.count({ where }),
    ])
    return NextResponse.json({ items, total, nextCursor: (page - 1) * limit + items.length < total ? page * limit : null })
  } catch (e) {
    return errorResponse(e)
  }
}
