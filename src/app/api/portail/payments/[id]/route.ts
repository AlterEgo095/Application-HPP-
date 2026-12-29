/** Portail : détail paiement du client (scope strict). */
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
    const payment = await db.payment.findFirst({
      where: { id, clientId: g.session.clientId },
      select: {
        id: true, reference: true, amount: true, currency: true, method: true,
        externalRef: true, paidAt: true, notes: true, status: true,
        invoice: { select: { id: true, number: true } },
        order: { select: { id: true, number: true } },
      },
    })
    if (!payment || payment.status !== 'COMPLETED') throw new HttpError(404, 'NOT_FOUND', 'Paiement introuvable')
    return NextResponse.json({ payment })
  } catch (e) {
    return errorResponse(e)
  }
}
