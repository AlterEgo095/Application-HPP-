/**
 * Export CSV rapports (ADMIN + COMMERCIAL) — Phase 7.5 GAP-ADMIN-4.
 * GET /api/gestion/reports/export?type=revenue|top-clients|shipments|payment-methods&period=…
 * Rate limit 1/min (bucket gestion-export) + audit REPORT_EXPORTED.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'
import { writeAuditLog } from '@/lib/hpp-audit'
import { csvBuild, exportFileName } from '@/lib/hpp-csv'
import { paymentMethodsReport, resolvePeriod, revenueReport, shipmentsReport, topClientsReport, type Period } from '@/lib/hpp-reports'

export const dynamic = 'force-dynamic'

const PERIODS: Period[] = ['3m', '6m', '12m', 'all', 'custom']

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  try {
    const ip = clientIp(req)
    if (!(await checkRateLimit('gestion-export', ip))) {
      return NextResponse.json({ error: 'RATE_LIMITED', message: 'Export limité à 1 fois par minute' }, { status: 429 })
    }
    const sp = req.nextUrl.searchParams
    const type = sp.get('type') ?? 'revenue'
    const period = (sp.get('period') ?? '12m') as Period
    if (!PERIODS.includes(period)) throw new HttpError(400, 'BAD_PERIOD', 'Période invalide')
    const range = resolvePeriod(period, sp.get('dateFrom') ?? undefined, sp.get('dateTo') ?? undefined)

    let header: string[]
    let rows: unknown[][]
    switch (type) {
      case 'revenue': {
        const r = await revenueReport(range)
        header = ['month', 'revenue', 'payments']
        rows = r.months.map((m) => [m.month, m.revenue, m.payments])
        break
      }
      case 'top-clients': {
        const r = await topClientsReport(range, 50)
        header = ['client', 'invoiced', 'paid', 'recoveryPct', 'shipments']
        rows = r.items.map((c) => [c.name, c.invoiced, c.paid, c.recoveryPct, c.shipments])
        break
      }
      case 'shipments': {
        const r = await shipmentsReport(range)
        header = ['month', 'shipments']
        rows = r.months.map((m) => [m.month, m.count])
        break
      }
      case 'payment-methods': {
        const r = await paymentMethodsReport(range)
        header = ['method', 'count', 'total', 'pct']
        rows = r.items.map((m) => [m.method, m.count, m.total, m.pct])
        break
      }
      default:
        throw new HttpError(400, 'BAD_TYPE', 'Type de rapport invalide')
    }

    await writeAuditLog({
      actorId: g.session.sub,
      actorRole: g.session.role,
      action: 'REPORT_EXPORTED',
      entity: 'Report',
      meta: { type, period, rows: rows.length },
    })
    const csv = csvBuild(header, rows)
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${exportFileName(`report-${type}`)}"`,
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
