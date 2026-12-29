/**
 * Sessions actives d'un staff (ADMIN) — Phase 7.5 GAP-ADMIN-1 / D-P7.5-2.
 * Sessions = RefreshToken non révoqués non expirés.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { listStaffSessions } from '@/lib/hpp-staff'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const sessions = await listStaffSessions(id)
    return NextResponse.json({ items: sessions })
  } catch (e) {
    return errorResponse(e)
  }
}
