/** Staff : transition de statut expédition (machine à états — §2.2). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { transitionShipment } from '@/lib/hpp-shipment-service'

export const dynamic = 'force-dynamic'

const schema = z.object({
  to: z.enum(['COLLECTED', 'IN_TRANSIT', 'CUSTOMS', 'DELIVERED', 'CANCELLED']),
  note: z.string().max(500).optional().nullable(),
  location: z.string().max(80).optional().nullable(),
  isPublic: z.boolean().optional(),
})

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const shipment = await transitionShipment(
      id,
      {
        to: parsed.data.to,
        note: parsed.data.note ?? undefined,
        location: parsed.data.location ?? undefined,
        isPublic: parsed.data.isPublic,
      },
      g.session.sub,
      g.session.role,
    )
    return NextResponse.json({ ok: true, shipment })
  } catch (e) {
    return errorResponse(e)
  }
}
