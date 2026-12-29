/**
 * Export CSV factures — vue filtrée SANS pagination + audit INVOICE_EXPORT.
 * Colonnes : ref,client,montant,devise,statut,dateEmission,dateEcheance,amountPaid,commandeRef.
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

const INVOICE_SORTS = ['createdAt', 'total', 'status', 'issuedAt', 'dueAt'] as const

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const ip = clientIp(req)
    const ok = await checkRateLimit('gestion-export', `${g.session.sub}:${ip}`)
    if (!ok) return NextResponse.json({ error: 'Export limité : 1 par minute' }, { status: 429 })

    const sp = req.nextUrl.searchParams
    const p = parseCommerceListParams(sp, INVOICE_SORTS, 'createdAt')
    const yearRaw = parseInt(sp.get('year') ?? '', 10)
    const year = Number.isFinite(yearRaw) && yearRaw > 1999 && yearRaw < 2100 ? yearRaw : undefined
    const where: Prisma.InvoiceWhereInput = {
      ...(year ? { createdAt: { gte: new Date(year, 0, 1), lt: new Date(year + 1, 0, 1) } } : createdAtRange(p)),
      ...(p.status && p.status !== 'ALL' ? { status: p.status } : {}),
      ...(p.currency ? { currency: p.currency } : {}),
      ...(p.clientId ? { clientId: p.clientId } : {}),
      ...(p.minAmount !== undefined || p.maxAmount !== undefined
        ? { total: { ...(p.minAmount !== undefined ? { gte: p.minAmount } : {}), ...(p.maxAmount !== undefined ? { lte: p.maxAmount } : {}) } }
        : {}),
      ...(p.search
        ? {
            OR: [
              { number: { contains: p.search } },
              { draftRef: { contains: p.search } },
              { client: { name: { contains: p.search } } },
            ],
          }
        : {}),
    }
    const invoices = await db.invoice.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { client: { select: { name: true } }, order: { select: { number: true } } },
    })
    const rows = invoices.map((inv) => [
      inv.number ?? inv.draftRef ?? '',
      inv.client.name,
      inv.total,
      inv.currency,
      inv.status,
      inv.issuedAt?.toISOString() ?? '',
      inv.dueAt?.toISOString() ?? '',
      inv.amountPaid,
      inv.order?.number ?? '',
    ])
    const csv = csvBuild(['ref', 'client', 'montant', 'devise', 'statut', 'dateEmission', 'dateEcheance', 'amountPaid', 'commandeRef'], rows)
    const fileName = exportFileName('invoices')
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'INVOICE_EXPORT',
      entity: 'Invoice', entityId: undefined, ip, meta: { rowCount: invoices.length },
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
