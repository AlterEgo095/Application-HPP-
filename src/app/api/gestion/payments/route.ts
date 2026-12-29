/** Staff paiements (Phase 3 §3.11) : GET liste paginée/filtrée + POST enregistrement (transaction atomique). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { parseCommerceListParams, createdAtRange, paginated } from '@/lib/hpp-commerce-filters'
import { createPayment } from '@/lib/hpp-payment-service'

export const dynamic = 'force-dynamic'

const PAYMENT_SORTS = ['createdAt', 'paidAt', 'amount'] as const

const ORDER_BY: Record<string, Prisma.PaymentOrderByWithRelationInput[]> = {
  createdAt: [{ createdAt: 'desc' }],
  paidAt: [{ paidAt: 'desc' }],
  amount: [{ amount: 'desc' }],
}

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const p = parseCommerceListParams(sp, PAYMENT_SORTS, 'createdAt')
    const method = sp.get('method')?.trim() || undefined
    const invoiceId = sp.get('invoiceId')?.trim() || undefined
    const where: Prisma.PaymentWhereInput = {
      ...createdAtRange(p),
      ...(p.currency ? { currency: p.currency } : {}),
      ...(p.clientId ? { clientId: p.clientId } : {}),
      ...(method ? { method } : {}),
      ...(invoiceId ? { invoiceId } : {}),
      ...(p.minAmount !== undefined || p.maxAmount !== undefined
        ? { amount: { ...(p.minAmount !== undefined ? { gte: p.minAmount } : {}), ...(p.maxAmount !== undefined ? { lte: p.maxAmount } : {}) } }
        : {}),
      ...(p.search
        ? {
            OR: [{ reference: { contains: p.search } }, { client: { name: { contains: p.search } } }],
          }
        : {}),
    }
    const [items, total] = await Promise.all([
      db.payment.findMany({
        where,
        orderBy: ORDER_BY[p.sort],
        skip: (p.page - 1) * p.limit,
        take: p.limit,
        select: {
          id: true, reference: true, amount: true, currency: true, method: true, externalRef: true,
          status: true, paidAt: true, cancelledAt: true, cancelReason: true, notes: true, createdAt: true,
          client: { select: { id: true, name: true, email: true } },
          invoice: { select: { id: true, number: true, status: true, currency: true } },
          order: { select: { id: true, number: true } },
        },
      }),
      db.payment.count({ where }),
    ])
    return NextResponse.json(paginated(items, p.page, p.limit, total))
  } catch (e) {
    return errorResponse(e)
  }
}

const createSchema = z.object({
  clientId: z.string().min(1),
  invoiceId: z.string().min(1).nullable().optional(),
  orderId: z.string().min(1).nullable().optional(),
  amount: z.number().positive(),
  currency: z.enum(['USD', 'CDF']).optional(),
  method: z.enum(['M_PESA', 'ORANGE', 'AIRTEL', 'VIREMENT', 'CASH', 'AUTRE']),
  externalRef: z.string().max(120).nullable().optional(),
  paidAt: z.coerce.date().optional(),
  notes: z.string().max(2000).nullable().optional(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const payment = await createPayment({ ...parsed.data, createdBy: g.session.sub })
    return NextResponse.json({ ok: true, payment }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
