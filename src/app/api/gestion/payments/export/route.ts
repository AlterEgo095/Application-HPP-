/**
 * Export CSV paiements — vue filtrée SANS pagination + audit PAYMENT_EXPORT.
 * Colonnes : ref,client,montant,devise,methode,statut,datePaiement,factureRef,refExterne.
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

const PAYMENT_SORTS = ['createdAt', 'paidAt', 'amount'] as const

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const ip = clientIp(req)
    const ok = await checkRateLimit('gestion-export', `${g.session.sub}:${ip}`)
    if (!ok) return NextResponse.json({ error: 'Export limité : 1 par minute' }, { status: 429 })

    const sp = req.nextUrl.searchParams
    const p = parseCommerceListParams(sp, PAYMENT_SORTS, 'createdAt')
    const method = sp.get('method')?.trim() || undefined
    const invoiceId = sp.get('invoiceId')?.trim() || undefined
    const where: Prisma.PaymentWhereInput = {
      ...createdAtRange(p),
      ...(p.currency ? { currency: p.currency } : {}),
      ...(p.clientId ? { clientId: p.clientId } : {}),
      ...(method ? { method } : {}),
      ...(invoiceId ? { invoiceId } : {}),
      ...(p.minAmount !== undefined || p.maxAmount !== undefined
        ? { amount: { ...(p.minAmount !== undefined ? { gte: p.minAmount } : {}), ...(p.maxAmount !== undefined ? { lte: p.maxAmount } : {}) } }
        : {}),
      ...(p.search
        ? {
            OR: [{ reference: { contains: p.search } }, { client: { name: { contains: p.search } } }],
          }
        : {}),
    }
    const payments = await db.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { client: { select: { name: true } }, invoice: { select: { number: true } } },
    })
    const rows = payments.map((pay) => [
      pay.reference,
      pay.client.name,
      pay.amount,
      pay.currency,
      pay.method,
      pay.status,
      pay.paidAt.toISOString(),
      pay.invoice?.number ?? '',
      pay.externalRef ?? '',
    ])
    const csv = csvBuild(['ref', 'client', 'montant', 'devise', 'methode', 'statut', 'datePaiement', 'factureRef', 'refExterne'], rows)
    const fileName = exportFileName('payments')
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'PAYMENT_EXPORT',
      entity: 'Payment', entityId: undefined, ip, meta: { rowCount: payments.length },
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
