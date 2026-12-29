/** Staff : ajout d'un événement libre sur la timeline (note interne ou publique). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { addShipmentEvent } from '@/lib/hpp-shipment-service'

export const dynamic = 'force-dynamic'

const schema = z.object({
  note: z.string().min(1).max(500),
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
    const event = await addShipmentEvent(
      id,
      { ...parsed.data, location: parsed.data.location ?? undefined },
      g.session.sub,
    )
    return NextResponse.json({ ok: true, event }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
