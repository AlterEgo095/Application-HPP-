/**
 * Facettes audit (ADMIN) — Phase 7.5 GAP-ADMIN-2.
 * Alimente les filtres : actions distinctes (avec count), entités, liste staff.
 */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { auditFacets } from '@/lib/hpp-audit-viewer'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    return NextResponse.json(await auditFacets())
  } catch (e) {
    return errorResponse(e)
  }
}
