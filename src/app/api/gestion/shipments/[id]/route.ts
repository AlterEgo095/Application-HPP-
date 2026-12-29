/** Staff : détail expédition (GET, events + documents) et modification infos (PATCH). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({
  origin: z.string().min(1).max(80).optional(),
  destination: z.string().min(1).max(80).optional(),
  mode: z.enum(['AIR', 'SEA', 'ROAD', 'EXPRESS']).optional(),
  carrier: z.string().max(80).nullable().optional(),
  trackingNumber: z.string().max(80).nullable().optional(),
  weight: z.number().positive().max(100000).nullable().optional(),
  dimensions: z.string().max(40).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
})

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const shipment = await db.shipment.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true, email: true, phone: true } },
        events: { orderBy: { createdAt: 'asc' } },
        documents: { where: { archivedAt: null }, orderBy: { createdAt: 'desc' } },
        order: { select: { id: true, number: true } },
      },
    })
    if (!shipment) throw new HttpError(404, 'NOT_FOUND', 'Expédition introuvable')
    // Noms des acteurs des events (ShipmentEvent porte actorId sans relation Prisma)
    const actorIds = [...new Set(shipment.events.map((e) => e.actorId).filter((v): v is string => !!v))]
    const actors = actorIds.length
      ? await db.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } })
      : []
    const actorName = new Map(actors.map((a) => [a.id, a.name]))
    const events = shipment.events.map((e) => ({
      ...e,
      actor: e.actorId ? { name: actorName.get(e.actorId) ?? null } : null,
    }))
    return NextResponse.json({ shipment: { ...shipment, events } })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const existing = await db.shipment.findUnique({ where: { id }, select: { id: true, status: true } })
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Expédition introuvable')
    if (existing.status === 'CANCELLED') {
      throw new HttpError(403, 'SHIPMENT_CANCELLED', 'Expédition annulée : non modifiable')
    }
    const shipment = await db.shipment.update({ where: { id }, data: parsed.data })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'UPDATE',
      entity: 'Shipment', entityId: id, meta: { fields: Object.keys(parsed.data) },
    })
    return NextResponse.json({ ok: true, shipment })
  } catch (e) {
    return errorResponse(e)
  }
}
