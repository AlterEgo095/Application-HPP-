/** Staff : annulation d'expédition — raison obligatoire (§2.2). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { cancelShipment } from '@/lib/hpp-shipment-service'

export const dynamic = 'force-dynamic'

const schema = z.object({ reason: z.string().min(5).max(500) })

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Raison obligatoire (5-500 caractères)' }, { status: 400 })
    }
    const shipment = await cancelShipment(id, parsed.data.reason, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true, shipment })
  } catch (e) {
    return errorResponse(e)
  }
}
