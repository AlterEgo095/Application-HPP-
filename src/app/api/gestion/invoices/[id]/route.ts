/**
 * Détail facture (staff) : GET (+paiements), PATCH (DRAFT only — service 403 sinon),
 * DELETE → 403 TOUJOURS (aucune suppression : VOID uniquement, interdits 25/27).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { updateInvoice } from '@/lib/hpp-invoice-service'

export const dynamic = 'force-dynamic'

const INVOICE_DETAIL_INCLUDE = {
  client: { select: { id: true, name: true, email: true, phone: true, address: true, city: true, country: true, nif: true, rccm: true } },
  order: { select: { id: true, number: true, status: true } },
  lines: { orderBy: { position: 'asc' as const } },
  payments: {
    orderBy: { paidAt: 'desc' as const },
    select: { id: true, reference: true, amount: true, currency: true, method: true, status: true, paidAt: true, cancelledAt: true, cancelReason: true, externalRef: true },
  },
} as const

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const invoice = await db.invoice.findUnique({ where: { id }, include: INVOICE_DETAIL_INCLUDE })
    if (!invoice) return NextResponse.json({ error: 'NOT_FOUND', message: 'Facture introuvable' }, { status: 404 })
    return NextResponse.json({ invoice })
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
  dueAt: z.coerce.date().nullable().optional(),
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
    const invoice = await updateInvoice(id, g.session.sub, g.session.role, parsed.data)
    return NextResponse.json({ ok: true, invoice })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(_req: NextRequest, _ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  // Aucune suppression de facture — annulation (VOID) uniquement (§7.3, interdits 25/27).
  return errorResponse(new HttpError(403, 'DELETE_FORBIDDEN', 'Suppression interdite — utiliser VOID'))
}
