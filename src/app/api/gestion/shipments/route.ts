/** Staff : expéditions — GET liste (filtres + pagination) + POST création (Phase 4). */
import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { createShipment } from '@/lib/hpp-shipment-service'

export const dynamic = 'force-dynamic'

const createSchema = z.object({
  clientId: z.string().min(1),
  origin: z.string().min(1).max(80),
  destination: z.string().min(1).max(80),
  mode: z.enum(['AIR', 'SEA', 'ROAD', 'EXPRESS']).optional(),
  carrier: z.string().max(80).optional().nullable(),
  trackingNumber: z.string().max(80).optional().nullable(),
  weight: z.number().positive().max(100000).optional().nullable(),
  dimensions: z.string().max(40).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  orderId: z.string().optional().nullable(),
})

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const status = sp.get('status') ?? undefined
    const clientId = sp.get('clientId') ?? undefined
    const search = sp.get('q')?.trim() ?? undefined
    const page = Math.max(1, Number(sp.get('page') ?? 1) || 1)
    const limit = Math.min(50, Math.max(1, Number(sp.get('limit') ?? 20) || 20))

    const where: Prisma.ShipmentWhereInput = {
      ...(status && status !== 'ALL' ? { status } : {}),
      ...(clientId ? { clientId } : {}),
      ...(search
        ? {
            OR: [
              { number: { contains: search } },
              { trackingId: { contains: search } },
              { trackingNumber: { contains: search } },
              { origin: { contains: search } },
              { destination: { contains: search } },
              { client: { name: { contains: search } } },
            ],
          }
        : {}),
    }

    const [items, total] = await Promise.all([
      db.shipment.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          client: { select: { id: true, name: true, email: true } },
          events: { orderBy: { createdAt: 'desc' }, take: 1 },
          _count: { select: { documents: true } },
        },
      }),
      db.shipment.count({ where }),
    ])
    return NextResponse.json({ items, total, page, limit })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const shipment = await createShipment(parsed.data, g.session.sub)
    return NextResponse.json({ ok: true, shipment }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
