/**
 * Export CSV commandes — vue filtrée SANS pagination + audit ORDER_EXPORT.
 * Colonnes : ref,client,montant,devise,statut,source,dateCreation,quoteRef.
 */
import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'
import { parseCommerceListParams, createdAtRange } from '@/lib/hpp-commerce-filters'
import { csvBuild, exportFileName } from '@/lib/hpp-csv'
import { errorResponse } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

const ORDER_SORTS = ['createdAt', 'total', 'status', 'confirmedAt', 'deliveredAt'] as const

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const ip = clientIp(req)
    const ok = await checkRateLimit('gestion-export', `${g.session.sub}:${ip}`)
    if (!ok) return NextResponse.json({ error: 'Export limité : 1 par minute' }, { status: 429 })

    const sp = req.nextUrl.searchParams
    const p = parseCommerceListParams(sp, ORDER_SORTS, 'createdAt')
    const source = sp.get('source') // quote | manual
    const where: Prisma.OrderWhereInput = {
      ...createdAtRange(p),
      ...(p.status && p.status !== 'ALL' ? { status: p.status } : {}),
      ...(p.currency ? { currency: p.currency } : {}),
      ...(p.clientId ? { clientId: p.clientId } : {}),
      ...(source === 'quote' ? { quoteId: { not: null } } : source === 'manual' ? { quoteId: null } : {}),
      ...(p.minAmount !== undefined || p.maxAmount !== undefined
        ? { total: { ...(p.minAmount !== undefined ? { gte: p.minAmount } : {}), ...(p.maxAmount !== undefined ? { lte: p.maxAmount } : {}) } }
        : {}),
      ...(p.search
        ? {
            OR: [{ number: { contains: p.search } }, { client: { name: { contains: p.search } } }],
          }
        : {}),
    }
    const orders = await db.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { client: { select: { name: true } }, quote: { select: { number: true } } },
    })
    const rows = orders.map((o) => [
      o.number,
      o.client.name,
      o.total,
      o.currency,
      o.status,
      o.quoteId ? 'quote' : 'manual',
      o.createdAt.toISOString(),
      o.quote?.number ?? '',
    ])
    const csv = csvBuild(['ref', 'client', 'montant', 'devise', 'statut', 'source', 'dateCreation', 'quoteRef'], rows)
    const fileName = exportFileName('orders')
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'ORDER_EXPORT',
      entity: 'Order', entityId: undefined, ip, meta: { rowCount: orders.length },
    })
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
