/** Annulation commande (PENDING|CONFIRMED|IN_PROGRESS → CANCELLED, motif obligatoire). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { cancelOrder } from '@/lib/hpp-order-service'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = z.object({ reason: z.string().min(1).max(500) }).safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'REASON_REQUIRED', message: 'Motif requis (3-500 caractères)' }, { status: 400 })
    }
    const order = await cancelOrder(id, parsed.data.reason, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true, order })
  } catch (e) {
    return errorResponse(e)
  }
}
