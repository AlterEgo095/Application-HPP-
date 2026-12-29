/** Staff devis (Phase 3) : GET liste paginée/filtrée + POST création DRAFT. RBAC : tout staff. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { parseCommerceListParams, createdAtRange, paginated } from '@/lib/hpp-commerce-filters'
import { createQuote } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

const QUOTE_SORTS = ['createdAt', 'sentAt', 'total', 'status', 'expiresAt'] as const

const ORDER_BY: Record<string, Prisma.QuoteOrderByWithRelationInput[]> = {
  createdAt: [{ createdAt: 'desc' }],
  sentAt: [{ sentAt: 'desc' }, { createdAt: 'desc' }],
  total: [{ total: 'desc' }],
  status: [{ status: 'asc' }, { createdAt: 'desc' }],
  expiresAt: [{ expiresAt: 'desc' }, { createdAt: 'desc' }],
}

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const p = parseCommerceListParams(req.nextUrl.searchParams, QUOTE_SORTS, 'createdAt')
    const where: Prisma.QuoteWhereInput = {
      ...createdAtRange(p),
      ...(p.status && p.status !== 'ALL' ? { status: p.status } : {}),
      ...(p.currency ? { currency: p.currency } : {}),
      ...(p.clientId ? { clientId: p.clientId } : {}),
      ...(p.minAmount !== undefined || p.maxAmount !== undefined
        ? { total: { ...(p.minAmount !== undefined ? { gte: p.minAmount } : {}), ...(p.maxAmount !== undefined ? { lte: p.maxAmount } : {}) } }
        : {}),
      ...(p.search
        ? {
            OR: [
              { number: { contains: p.search } },
              { client: { name: { contains: p.search } } },
              { client: { email: { contains: p.search } } },
            ],
          }
        : {}),
    }
    const [items, total] = await Promise.all([
      db.quote.findMany({
        where,
        orderBy: ORDER_BY[p.sort],
        skip: (p.page - 1) * p.limit,
        take: p.limit,
        select: {
          id: true, number: true, status: true, currency: true, exchangeRate: true,
          subtotal: true, discount: true, discountType: true, taxRate: true, taxAmount: true, total: true,
          validityDays: true, createdAt: true, updatedAt: true, sentAt: true, acceptedAt: true,
          refusedAt: true, cancelledAt: true, expiresAt: true, pdfPath: true, createdBy: true,
          client: { select: { id: true, name: true, email: true } },
        },
      }),
      db.quote.count({ where }),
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
  lines: linesSchema,
  discount: z.number().min(0).optional(),
  discountType: z.enum(['PERCENT', 'FIXED']).nullable().optional(),
  taxRate: z.number().min(0).max(100).optional(),
  currency: z.enum(['USD', 'CDF']).optional(),
  exchangeRate: z.number().positive().nullable().optional(),
  notesInternal: z.string().max(2000).nullable().optional(),
  notesPublic: z.string().max(2000).nullable().optional(),
  validityDays: z.union([z.literal(7), z.literal(15), z.literal(30), z.literal(60), z.literal(90)]).optional(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const d = parsed.data
    const quote = await createQuote({ ...d, createdBy: g.session.sub })
    return NextResponse.json({ ok: true, quote }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
