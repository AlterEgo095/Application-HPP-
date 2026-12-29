/** Portail : documents du client (scoped, non-archivés, isInternal=false uniquement — §7.3). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const sp = new URL(req.url).searchParams
    const page = Math.max(1, Number(sp.get('page') ?? 1) || 1)
    const limit = Math.min(50, Math.max(1, Number(sp.get('limit') ?? 20) || 20))
    const docType = sp.get('docType') ?? undefined

    const where = {
      clientId: g.session.clientId,
      isInternal: false,
      archivedAt: null,
      ...(docType && docType !== 'ALL' ? { docType } : {}),
    }

    const [items, total] = await Promise.all([
      db.document.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, docType: true, title: true, mimeType: true, sizeBytes: true,
          createdAt: true, shipmentId: true,
          shipment: { select: { number: true } },
        },
      }),
      db.document.count({ where }),
    ])
    return NextResponse.json({ items, total, page, limit })
  } catch (e) {
    return errorResponse(e)
  }
}
