/**
 * Rapport top clients (ADMIN + COMMERCIAL) — Phase 7.5 GAP-ADMIN-4.
 * GET /api/gestion/reports/top-clients?period=12m&limit=10
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { resolvePeriod, topClientsReport, type Period } from '@/lib/hpp-reports'

export const dynamic = 'force-dynamic'

const PERIODS: Period[] = ['3m', '6m', '12m', 'all', 'custom']

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const period = (sp.get('period') ?? '12m') as Period
    if (!PERIODS.includes(period)) throw new HttpError(400, 'BAD_PERIOD', 'Période invalide')
    const limit = Math.min(50, Math.max(1, Number(sp.get('limit') ?? 10) || 10))
    const range = resolvePeriod(period, sp.get('dateFrom') ?? undefined, sp.get('dateTo') ?? undefined)
    return NextResponse.json(await topClientsReport(range, limit))
  } catch (e) {
    return errorResponse(e)
  }
}
