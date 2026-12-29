/** Détail commande (staff) : GET, PATCH (PENDING|CONFIRMED selon service), DELETE (PENDING only). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { updateOrder, deleteOrder } from '@/lib/hpp-order-service'

export const dynamic = 'force-dynamic'

const ORDER_DETAIL_INCLUDE = {
  client: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, country: true, nif: true, rccm: true } },
  quote: { select: { id: true, number: true, status: true } },
  lines: { orderBy: { position: 'asc' as const } },
  invoices: { select: { id: true, number: true, status: true, total: true, currency: true, amountPaid: true, issuedAt: true }, orderBy: { createdAt: 'desc' } },
  payments: { where: { status: 'COMPLETED' }, select: { id: true, reference: true, amount: true, currency: true, method: true, paidAt: true }, orderBy: { paidAt: 'desc' } },
  shipments: { select: { id: true, number: true, status: true, origin: true, destination: true } },
} as const

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const order = await db.order.findUnique({ where: { id }, include: ORDER_DETAIL_INCLUDE })
    if (!order) return NextResponse.json({ error: 'NOT_FOUND', message: 'Commande introuvable' }, { status: 404 })
    return NextResponse.json({ order })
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

const patchSchema = z.object({
  lines: linesSchema.optional(),
  discount: z.number().min(0).optional(),
  discountType: z.enum(['PERCENT', 'FIXED']).nullable().optional(),
  taxRate: z.number().min(0).max(100).optional(),
  currency: z.enum(['USD', 'CDF']).optional(),
  exchangeRate: z.number().positive().nullable().optional(),
  notesInternal: z.string().max(2000).nullable().optional(),
  notesPublic: z.string().max(2000).nullable().optional(),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const order = await updateOrder(id, g.session.sub, g.session.role, parsed.data)
    return NextResponse.json({ ok: true, order })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    await deleteOrder(id, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
