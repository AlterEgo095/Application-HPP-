/**
 * Réactivation staff (ADMIN) — Phase 7.5 GAP-ADMIN-1.
 * isActive=true, reset des champs de désactivation, tokenVersion++.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { reactivateStaff } from '@/lib/hpp-staff'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const user = await reactivateStaff({ sub: g.session.sub, role: g.session.role }, id)
    return NextResponse.json({ ok: true, user })
  } catch (e) {
    return errorResponse(e)
  }
}
