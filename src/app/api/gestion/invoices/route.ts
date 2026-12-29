/** Staff factures (Phase 3) : GET liste paginée/filtrée (+year) + POST création DRAFT (aucun numéro légal, D-P3-1). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { parseCommerceListParams, createdAtRange, paginated } from '@/lib/hpp-commerce-filters'
import { createInvoice } from '@/lib/hpp-invoice-service'

export const dynamic = 'force-dynamic'

const INVOICE_SORTS = ['createdAt', 'total', 'status', 'issuedAt', 'dueAt'] as const

const ORDER_BY: Record<string, Prisma.InvoiceOrderByWithRelationInput[]> = {
  createdAt: [{ createdAt: 'desc' }],
  total: [{ total: 'desc' }],
  status: [{ status: 'asc' }, { createdAt: 'desc' }],
  issuedAt: [{ issuedAt: 'desc' }, { createdAt: 'desc' }],
  dueAt: [{ dueAt: 'desc' }, { createdAt: 'desc' }],
}

const INVOICE_LIST_SELECT = {
  id: true, number: true, draftRef: true, status: true, currency: true, exchangeRate: true,
  subtotal: true, discount: true, discountType: true, taxRate: true, taxAmount: true, total: true,
  amountPaid: true, createdAt: true, updatedAt: true, issuedAt: true, dueAt: true,
  voidedAt: true, pdfPath: true, createdBy: true,
  client: { select: { id: true, name: true, email: true } },
  order: { select: { id: true, number: true, status: true } },
} as const

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const p = parseCommerceListParams(sp, INVOICE_SORTS, 'createdAt')
    const yearRaw = parseInt(sp.get('year') ?? '', 10)
    const year = Number.isFinite(yearRaw) && yearRaw > 1999 && yearRaw < 2100 ? yearRaw : undefined
    const where: Prisma.InvoiceWhereInput = {
      ...(year
        ? { createdAt: { gte: new Date(year, 0, 1), lt: new Date(year + 1, 0, 1) } }
        : createdAtRange(p)),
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
              { draftRef: { contains: p.search } },
              { client: { name: { contains: p.search } } },
            ],
          }
        : {}),
    }
    const [items, total] = await Promise.all([
      db.invoice.findMany({
        where,
        orderBy: ORDER_BY[p.sort],
        skip: (p.page - 1) * p.limit,
        take: p.limit,
        select: INVOICE_LIST_SELECT,
      }),
      db.invoice.count({ where }),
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
  orderId: z.string().min(1).nullable().optional(),
  lines: linesSchema,
  discount: z.number().min(0).optional(),
  discountType: z.enum(['PERCENT', 'FIXED']).nullable().optional(),
  taxRate: z.number().min(0).max(100).optional(),
  currency: z.enum(['USD', 'CDF']).optional(),
  exchangeRate: z.number().positive().nullable().optional(),
  notesInternal: z.string().max(2000).nullable().optional(),
  notesPublic: z.string().max(2000).nullable().optional(),
  dueAt: z.coerce.date().nullable().optional(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const invoice = await createInvoice({ ...parsed.data, createdBy: g.session.sub })
    return NextResponse.json({ ok: true, invoice }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
