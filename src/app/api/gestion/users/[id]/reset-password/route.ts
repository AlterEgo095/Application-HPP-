/**
 * Reset password staff (ADMIN) — Phase 7.5 GAP-ADMIN-1.
 * Génère un password temp 16 chars, tokenVersion++ (tous les JWT/refresh du
 * compte cible deviennent invalides), retourne le password en clair UNE SEULE FOIS.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { resetStaffPassword } from '@/lib/hpp-staff'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const { tempPassword } = await resetStaffPassword({ sub: g.session.sub, role: g.session.role }, id)
    return NextResponse.json({ ok: true, tempPassword })
  } catch (e) {
    return errorResponse(e)
  }
}
