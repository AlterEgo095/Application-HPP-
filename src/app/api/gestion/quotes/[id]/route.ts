/** Détail devis (staff) : GET avec client+lignes, PATCH (DRAFT only), DELETE (DRAFT only). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { updateQuote, deleteQuote } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

const QUOTE_DETAIL_INCLUDE = {
  client: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, country: true, nif: true, rccm: true } },
  lines: { orderBy: { position: 'asc' as const } },
} as const

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const quote = await db.quote.findUnique({ where: { id }, include: QUOTE_DETAIL_INCLUDE })
    if (!quote) return NextResponse.json({ error: 'NOT_FOUND', message: 'Devis introuvable' }, { status: 404 })
    return NextResponse.json({ quote })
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
  clientId: z.string().min(1).optional(),
  lines: linesSchema.optional(),
  discount: z.number().min(0).optional(),
  discountType: z.enum(['PERCENT', 'FIXED']).nullable().optional(),
  taxRate: z.number().min(0).max(100).optional(),
  currency: z.enum(['USD', 'CDF']).optional(),
  exchangeRate: z.number().positive().nullable().optional(),
  notesInternal: z.string().max(2000).nullable().optional(),
  notesPublic: z.string().max(2000).nullable().optional(),
  validityDays: z.union([z.literal(7), z.literal(15), z.literal(30), z.literal(60), z.literal(90)]).optional(),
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
    const quote = await updateQuote(id, g.session.sub, parsed.data)
    return NextResponse.json({ ok: true, quote })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    await deleteQuote(id, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
