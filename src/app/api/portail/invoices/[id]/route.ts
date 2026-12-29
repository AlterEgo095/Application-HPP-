/** Portail : détail facture du client — lignes, dates, solde, paiements liés (scope strict). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const invoice = await db.invoice.findFirst({
      where: { id, clientId: g.session.clientId, status: { in: ['ISSUED', 'VOID'] } },
      include: {
        order: { select: { id: true, number: true } },
        lines: { orderBy: { position: 'asc' } },
        payments: {
          where: { status: 'COMPLETED' },
          select: { id: true, reference: true, amount: true, currency: true, method: true, paidAt: true },
          orderBy: { paidAt: 'desc' },
        },
      },
    })
    if (!invoice) throw new HttpError(404, 'NOT_FOUND', 'Facture introuvable')
    return NextResponse.json({
      invoice: {
        id: invoice.id, number: invoice.number, status: invoice.status, currency: invoice.currency,
        exchangeRate: invoice.exchangeRate, subtotal: invoice.subtotal, discount: invoice.discount,
        discountType: invoice.discountType, taxRate: invoice.taxRate, taxAmount: invoice.taxAmount,
        total: invoice.total, amountPaid: invoice.amountPaid,
        balance: Math.round((invoice.total - invoice.amountPaid) * 100) / 100,
        notesPublic: invoice.notesPublic, issuedAt: invoice.issuedAt, dueAt: invoice.dueAt,
        voidedAt: invoice.voidedAt, voidReason: invoice.voidReason,
        order: invoice.order, lines: invoice.lines, payments: invoice.payments,
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
