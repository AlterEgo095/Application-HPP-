/**
 * Facturation d'une commande (Phase 3 §3.10) — crée une facture DRAFT depuis les lignes
 * de la commande (client, montants, devise, notes repris tels quels). Le service
 * createInvoice refuse les commandes annulées (interdit 44) et les clients archivés.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { createInvoice } from '@/lib/hpp-invoice-service'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const order = await db.order.findUnique({
      where: { id },
      include: { lines: { orderBy: { position: 'asc' as const } } },
    })
    if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Commande introuvable')
    const invoice = await createInvoice({
      clientId: order.clientId,
      orderId: order.id,
      lines: order.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice })),
      discount: order.discount,
      discountType: (order.discountType as 'PERCENT' | 'FIXED' | null) ?? undefined,
      taxRate: order.taxRate,
      currency: order.currency,
      exchangeRate: order.exchangeRate,
      notesInternal: order.notesInternal,
      notesPublic: order.notesPublic,
      createdBy: g.session.sub,
    })
    return NextResponse.json({ ok: true, invoice }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
