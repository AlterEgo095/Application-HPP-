/** Portail : expéditions du client (scoped — jamais celles des autres, §7.3). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  const items = await db.shipment.findMany({
    where: { clientId: g.session.clientId },
    orderBy: { updatedAt: 'desc' },
    take: 100,
    include: { events: { orderBy: { createdAt: 'desc' }, take: 1 } },
  })
  return NextResponse.json({ items })
}
