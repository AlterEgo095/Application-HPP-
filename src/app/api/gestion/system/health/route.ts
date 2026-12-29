/**
 * Santé système (ADMIN) — Phase 7.5 GAP-ADMIN-5.
 * GET /api/gestion/system/health
 */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { getSystemHealth } from '@/lib/hpp-system'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    return NextResponse.json(await getSystemHealth())
  } catch (e) {
    return errorResponse(e)
  }
}
