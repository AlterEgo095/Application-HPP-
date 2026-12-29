/**
 * Annulation paiement — ADMIN ONLY (§7.4 : opération financière sensible).
 * Raison ≥ 10 chars, décrément atomique amountPaid (géré par le service).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { cancelPayment } from '@/lib/hpp-payment-service'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = z.object({ reason: z.string().min(1).max(500) }).safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'REASON_REQUIRED', message: 'Motif d\u2019annulation obligatoire (10-500 caractères)' }, { status: 400 })
    }
    await cancelPayment(id, parsed.data.reason, g.session.sub, g.session.role)
    const payment = await db.payment.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true, email: true } },
        invoice: { select: { id: true, number: true, status: true, currency: true, total: true, amountPaid: true } },
        order: { select: { id: true, number: true } },
      },
    })
    return NextResponse.json({ ok: true, payment })
  } catch (e) {
    return errorResponse(e)
  }
}
