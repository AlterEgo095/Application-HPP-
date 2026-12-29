/** Portail : profil + KPIs personnels (scoped par withClientScope). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  const { clientId } = g.session
  const client = await db.client.findUnique({
    where: { id: clientId },
    select: { id: true, name: true, email: true, phone: true, company: true, status: true, city: true, country: true, createdAt: true },
  })
  if (!client) return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })
  const [shipmentsActive, quotesToValidate, invoicesUnpaid, unread, lastEvents] = await Promise.all([
    db.shipment.count({ where: { clientId, status: { in: ['COLLECTED', 'IN_TRANSIT', 'CUSTOMS'] } } }),
    db.quote.count({ where: { clientId, status: 'SENT' } }),
    db.invoice.count({ where: { clientId, status: 'ISSUED', amountPaid: { lt: 1000000 } } }),
    db.notification.count({ where: { clientId, channel: 'IN_APP', readAt: null } }),
    db.shipment.findMany({
      where: { clientId },
      orderBy: { updatedAt: 'desc' },
      take: 3,
      select: { number: true, trackingId: true, origin: true, destination: true, status: true, updatedAt: true },
    }),
  ])
  return NextResponse.json({ client, kpis: { shipmentsActive, quotesToValidate, invoicesUnpaid, unread }, lastEvents })
}
