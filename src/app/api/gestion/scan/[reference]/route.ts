/** Staff : résolution d'un code scanné (trackingId ou numéro EXP) → expédition complète (< 1 s). */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ reference: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { reference } = await ctx.params
    const code = decodeURIComponent(reference).trim()
    if (!code) return NextResponse.json({ error: 'Code vide' }, { status: 400 })

    const shipment = await db.shipment.findFirst({
      where: {
        OR: [
          { trackingId: code },
          { number: code },
          { trackingNumber: code },
        ],
      },
      include: {
        client: { select: { id: true, name: true } },
        events: { orderBy: { createdAt: 'asc' }, take: 1 },
      },
    })
    if (!shipment) {
      await import('@/lib/hpp-audit').then((m) =>
        m.writeAuditLog({
          actorId: g.session.sub,
          actorRole: g.session.role,
          action: 'SCAN_MISS',
          entity: 'Shipment',
          entityId: code,
        }),
      )
      return NextResponse.json({ error: 'Code inconnu' }, { status: 404 })
    }
    return NextResponse.json({
      shipment: {
        id: shipment.id,
        number: shipment.number,
        trackingId: shipment.trackingId,
        status: shipment.status,
        origin: shipment.origin,
        destination: shipment.destination,
        client: shipment.client,
      },
      url: `/gestion/shipments/${shipment.id}`,
    })
  } catch (e) {
    return errorResponse(e)
  }
}
