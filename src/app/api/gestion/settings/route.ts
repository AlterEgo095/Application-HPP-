/**
 * Settings entreprise (ADMIN) — Phase 7.5 GAP-ADMIN-3.
 * GET /api/gestion/settings : toutes les configs groupées par catégorie
 * (flag `missing` pour required vides → warning UI).
 */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { listCompanyConfigs } from '@/lib/hpp-company-settings'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    return NextResponse.json(await listCompanyConfigs())
  } catch (e) {
    return errorResponse(e)
  }
}
