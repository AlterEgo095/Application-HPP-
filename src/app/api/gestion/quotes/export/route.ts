/**
 * Export CSV devis — vue filtrée actuelle SANS pagination (Phase 2 §3.1 pattern).
 * Rate limit bucket 'gestion-export' (1/min/user) + audit QUOTE_EXPORT.
 * Colonnes : ref,client,montant,devise,statut,dateCreation,dateEnvoi,dateAcceptation.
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

const QUOTE_SORTS = ['createdAt', 'sentAt', 'total', 'status', 'expiresAt'] as const

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const ip = clientIp(req)
    const ok = await checkRateLimit('gestion-export', `${g.session.sub}:${ip}`)
    if (!ok) return NextResponse.json({ error: 'Export limité : 1 par minute' }, { status: 429 })

    const p = parseCommerceListParams(req.nextUrl.searchParams, QUOTE_SORTS, 'createdAt')
    const where: Prisma.QuoteWhereInput = {
      ...createdAtRange(p),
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
              { client: { name: { contains: p.search } } },
              { client: { email: { contains: p.search } } },
            ],
          }
        : {}),
    }
    const quotes = await db.quote.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { client: { select: { name: true } } },
    })
    const rows = quotes.map((q) => [
      q.number,
      q.client.name,
      q.total,
      q.currency,
      q.status,
      q.createdAt.toISOString(),
      q.sentAt?.toISOString() ?? '',
      q.acceptedAt?.toISOString() ?? '',
    ])
    const csv = csvBuild(['ref', 'client', 'montant', 'devise', 'statut', 'dateCreation', 'dateEnvoi', 'dateAcceptation'], rows)
    const fileName = exportFileName('quotes')
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'QUOTE_EXPORT',
      entity: 'Quote', entityId: undefined, ip, meta: { rowCount: quotes.length },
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
