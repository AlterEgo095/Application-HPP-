/**
 * Cron quotidien forcé (ADMIN) — Phase 7.5 GAP-ADMIN-5.
 * POST /api/gestion/system/run-cron — mêmes fonctions que /api/cron/daily,
 * audit CRON_DAILY (alimente last_cron du dashboard santé).
 */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { runDailyCron } from '@/lib/hpp-system'

export const dynamic = 'force-dynamic'

export async function POST() {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const result = await runDailyCron({ sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, result })
  } catch (e) {
    return errorResponse(e)
  }
}
