/** Portail : factures du client (ISSUED + VOID avec bandeau ANNULÉE — jamais DRAFT). */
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
    const year = url.searchParams.get('year')
    const where = {
      clientId: g.session.clientId,
      status: { in: ['ISSUED', 'VOID'] }, // jamais DRAFT
      ...(year ? { issuedAt: { gte: new Date(`${year}-01-01T00:00:00.000Z`), lt: new Date(`${Number(year) + 1}-01-01T00:00:00.000Z`) } } : {}),
    }
    const [items, total] = await Promise.all([
      db.invoice.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, number: true, draftRef: true, status: true, currency: true,
          total: true, amountPaid: true, dueAt: true, issuedAt: true, voidedAt: true,
          order: { select: { id: true, number: true } },
        },
      }),
      db.invoice.count({ where }),
    ])
    return NextResponse.json({ items, total, nextCursor: (page - 1) * limit + items.length < total ? page * limit : null })
  } catch (e) {
    return errorResponse(e)
  }
}
