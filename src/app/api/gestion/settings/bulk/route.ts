/**
 * Bulk settings (ADMIN) — Phase 7.5 GAP-ADMIN-3.
 * POST /api/gestion/settings/bulk  body: { values: { key: value, ... } }
 * Transaction unique + un seul audit récapitulatif + invalidation cache.
 * Réponse : { updated: [...], rejected: [{key, reason}] } (208-like partiel).
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { updateCompanyConfigsBulk } from '@/lib/hpp-company-settings'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const body = await req.json().catch(() => null)
    const values = body?.values
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      return NextResponse.json({ error: 'Champs invalides' }, { status: 400 })
    }
    const result = await updateCompanyConfigsBulk({ sub: g.session.sub, role: g.session.role }, values as Record<string, unknown>)
    return NextResponse.json({ ok: result.rejected.length === 0, ...result })
  } catch (e) {
    return errorResponse(e)
  }
}
