/** Portail : devis du client (scoped) — statuts visibles (jamais DRAFT — brouillons staff). */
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
    const where = {
      clientId: g.session.clientId,
      // Jamais DRAFT côté client (brouillons internes staff)
      ...(status && status !== 'DRAFT' ? { status } : { status: { notIn: ['DRAFT'] } }),
    }
    const [items, total] = await Promise.all([
      db.quote.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, number: true, status: true, currency: true, total: true, subtotal: true,
          expiresAt: true, sentAt: true, createdAt: true,
        },
      }),
      db.quote.count({ where }),
    ])
    return NextResponse.json({ items, total, nextCursor: (page - 1) * limit + items.length < total ? page * limit : null })
  } catch (e) {
    return errorResponse(e)
  }
}
