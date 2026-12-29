/** Confirmation commande PENDING → CONFIRMED. */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { confirmOrder } from '@/lib/hpp-order-service'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const order = await confirmOrder(id, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true, order })
  } catch (e) {
    return errorResponse(e)
  }
}
