/** Staff commandes (Phase 3) : GET liste paginée/filtrée + POST création (depuis devis ACCEPTED ou manuelle). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { parseCommerceListParams, createdAtRange, paginated } from '@/lib/hpp-commerce-filters'
import { createOrder } from '@/lib/hpp-order-service'

export const dynamic = 'force-dynamic'

const ORDER_SORTS = ['createdAt', 'total', 'status', 'confirmedAt', 'deliveredAt'] as const

const ORDER_BY: Record<string, Prisma.OrderOrderByWithRelationInput[]> = {
  createdAt: [{ createdAt: 'desc' }],
  total: [{ total: 'desc' }],
  status: [{ status: 'asc' }, { createdAt: 'desc' }],
  confirmedAt: [{ confirmedAt: 'desc' }, { createdAt: 'desc' }],
  deliveredAt: [{ deliveredAt: 'desc' }, { createdAt: 'desc' }],
}

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const p = parseCommerceListParams(sp, ORDER_SORTS, 'createdAt')
    const source = sp.get('source') // quote | manual
    const where: Prisma.OrderWhereInput = {
      ...createdAtRange(p),
      ...(p.status && p.status !== 'ALL' ? { status: p.status } : {}),
      ...(p.currency ? { currency: p.currency } : {}),
      ...(p.clientId ? { clientId: p.clientId } : {}),
      ...(source === 'quote' ? { quoteId: { not: null } } : source === 'manual' ? { quoteId: null } : {}),
      ...(p.minAmount !== undefined || p.maxAmount !== undefined
        ? { total: { ...(p.minAmount !== undefined ? { gte: p.minAmount } : {}), ...(p.maxAmount !== undefined ? { lte: p.maxAmount } : {}) } }
        : {}),
      ...(p.search
        ? {
            OR: [{ number: { contains: p.search } }, { client: { name: { contains: p.search } } }],
          }
        : {}),
    }
    const [items, total] = await Promise.all([
      db.order.findMany({
        where,
        orderBy: ORDER_BY[p.sort],
        skip: (p.page - 1) * p.limit,
        take: p.limit,
        select: {
          id: true, number: true, status: true, currency: true, exchangeRate: true,
          subtotal: true, discount: true, discountType: true, taxRate: true, taxAmount: true, total: true,
          quoteId: true, createdAt: true, updatedAt: true, confirmedAt: true, startedAt: true,
          deliveredAt: true, cancelledAt: true, createdBy: true,
          client: { select: { id: true, name: true, email: true } },
          quote: { select: { id: true, number: true, status: true } },
        },
      }),
      db.order.count({ where }),
    ])
    return NextResponse.json(paginated(items, p.page, p.limit, total))
  } catch (e) {
    return errorResponse(e)
  }
}

const linesSchema = z
  .array(
    z.object({
      description: z.string().min(1).max(500),
      quantity: z.number().positive(),
      unitPrice: z.number().min(0),
    }),
  )
  .min(1)

const createSchema = z.object({
  clientId: z.string().min(1),
  quoteId: z.string().min(1).nullable().optional(),
  lines: linesSchema,
  discount: z.number().min(0).optional(),
  discountType: z.enum(['PERCENT', 'FIXED']).nullable().optional(),
  taxRate: z.number().min(0).max(100).optional(),
  currency: z.enum(['USD', 'CDF']).optional(),
  exchangeRate: z.number().positive().nullable().optional(),
  notesInternal: z.string().max(2000).nullable().optional(),
  notesPublic: z.string().max(2000).nullable().optional(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const order = await createOrder({ ...parsed.data, createdBy: g.session.sub })
    return NextResponse.json({ ok: true, order }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
