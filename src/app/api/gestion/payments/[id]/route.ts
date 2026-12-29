/** Détail paiement (staff) — référence PAY, facture/commande liées. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const payment = await db.payment.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true, email: true, phone: true } },
        invoice: { select: { id: true, number: true, status: true, currency: true, total: true, amountPaid: true } },
        order: { select: { id: true, number: true, status: true } },
      },
    })
    if (!payment) return NextResponse.json({ error: 'NOT_FOUND', message: 'Paiement introuvable' }, { status: 404 })
    return NextResponse.json({ payment })
  } catch (e) {
    return errorResponse(e)
  }
}
