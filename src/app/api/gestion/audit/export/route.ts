/**
 * Export CSV audit (ADMIN) — Phase 7.5 GAP-ADMIN-2.
 * Max 10 000 lignes, filtres appliqués, rate limit 1/min (bucket gestion-export).
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'
import { writeAuditLog } from '@/lib/hpp-audit'
import { csvBuild, exportFileName } from '@/lib/hpp-csv'
import { exportAuditCsv, type AuditFilters } from '@/lib/hpp-audit-viewer'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const ip = clientIp(req)
    if (!(await checkRateLimit('gestion-export', ip))) {
      return NextResponse.json({ error: 'RATE_LIMITED', message: 'Export limité à 1 fois par minute' }, { status: 429 })
    }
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
    const { header, rows, truncated } = await exportAuditCsv(filters)
    await writeAuditLog({
      actorId: g.session.sub,
      actorRole: g.session.role,
      action: 'AUDIT_EXPORTED',
      entity: 'AuditLog',
      meta: { rows: rows.length, truncated, filters: JSON.stringify(filters).slice(0, 500) },
    })
    const csv = csvBuild(header, rows)
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${exportFileName('audit')}"`,
        ...(truncated ? { 'X-Truncated': 'true' } : {}),
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
