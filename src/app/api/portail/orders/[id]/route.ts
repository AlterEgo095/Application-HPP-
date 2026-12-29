/** Portail : détail commande du client (lignes + factures + paiements liés, scope strict). */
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
    const order = await db.order.findFirst({
      where: { id, clientId: g.session.clientId },
      include: {
        quote: { select: { id: true, number: true } },
        lines: { orderBy: { position: 'asc' } },
        invoices: {
          where: { status: { in: ['ISSUED', 'VOID'] } },
          select: { id: true, number: true, status: true, total: true, currency: true, amountPaid: true, issuedAt: true },
        },
        payments: {
          where: { status: 'COMPLETED' },
          select: { id: true, reference: true, amount: true, currency: true, method: true, paidAt: true },
        },
      },
    })
    if (!order) throw new HttpError(404, 'NOT_FOUND', 'Commande introuvable')
    return NextResponse.json({ order })
  } catch (e) {
    return errorResponse(e)
  }
}
