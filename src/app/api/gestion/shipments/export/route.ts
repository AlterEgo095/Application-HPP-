/** Staff : export CSV des expéditions (vue filtrée) — rate limit 1/min + audit SHIPMENT_EXPORT. */
import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'
import { errorResponse } from '@/lib/hpp-errors'
import { exportShipmentsCsv } from '@/lib/hpp-shipment-service'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const ip = clientIp(req)
    const ok = await checkRateLimit('gestion-export', `${g.session.sub}:${ip}`)
    if (!ok) return NextResponse.json({ error: 'Export limité : 1 par minute' }, { status: 429 })

    const sp = req.nextUrl.searchParams
    const status = sp.get('status') ?? undefined
    const clientId = sp.get('clientId') ?? undefined
    const where: Prisma.ShipmentWhereInput = {
      ...(status && status !== 'ALL' ? { status } : {}),
      ...(clientId ? { clientId } : {}),
    }
    const csv = await exportShipmentsCsv(where)
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'SHIPMENT_EXPORT',
      entity: 'Shipment', ip, meta: { status, clientId },
    })
    const stamp = new Date().toISOString().slice(0, 10)
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="hpp-shipments-${stamp}.csv"`,
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
