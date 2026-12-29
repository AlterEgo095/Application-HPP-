/**
 * Révocation d'UNE session (ADMIN) — Phase 7.5 GAP-ADMIN-1.
 * DELETE /api/gestion/users/[id]/sessions/[sid] → revokedAt=now + audit.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { revokeStaffSession } from '@/lib/hpp-staff'

export const dynamic = 'force-dynamic'

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string; sid: string }> },
) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id, sid } = await ctx.params
    await revokeStaffSession({ sub: g.session.sub, role: g.session.role }, id, sid)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
