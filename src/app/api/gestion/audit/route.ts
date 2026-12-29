/**
 * Audit global (ADMIN) — Phase 7.5 GAP-ADMIN-2.
 * GET /api/gestion/audit?cursor=&actorId=&action=&entity=&entityId=&dateFrom=&dateTo=&search=&critical=true
 * Pagination cursor-based (keyset), 100/page.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { listAudit, type AuditFilters } from '@/lib/hpp-audit-viewer'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const filters: AuditFilters = {
      actorId: sp.get('actorId') ?? undefined,
      action: sp.get('action') ?? undefined,
      entity: sp.get('entity') ?? undefined,
      entityId: sp.get('entityId') ?? undefined,
      dateFrom: sp.get('dateFrom') ?? undefined,
      dateTo: sp.get('dateTo') ?? undefined,
      search: sp.get('search') ?? undefined,
      critical: sp.get('critical') === 'true' ? true : undefined,
    }
    const page = await listAudit(filters, sp.get('cursor') ?? undefined)
    return NextResponse.json(page)
  } catch (e) {
    return errorResponse(e)
  }
}
