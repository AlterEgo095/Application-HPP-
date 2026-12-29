/**
 * Statut légal entreprise (STAFF) — Phase 7.5 GAP-ADMIN-3 / B-7.
 * GET /api/gestion/settings/legal-status → { legalComplete, missing[] }
 * Utilisé par /gestion/invoices/[id] : warning avant émission si NIF/RCCM vides.
 */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { getCompanyData } from '@/lib/hpp-company-settings'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const c = await getCompanyData()
    const missing: string[] = []
    if (!c.nif) missing.push('NIF')
    if (!c.rccm) missing.push('RCCM')
    return NextResponse.json({ legalComplete: missing.length === 0, missing })
  } catch (e) {
    return errorResponse(e)
  }
}
