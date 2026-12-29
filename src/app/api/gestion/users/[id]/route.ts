/**
 * Staff [id] (ADMIN) — Phase 7.5 GAP-ADMIN-1.
 * GET   : détail staff (sessions actives, dernières actions).
 * PATCH : modification nom / email / rôle / téléphone (protections self-role + dernier ADMIN).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { getStaffDetail, updateStaff, STAFF_SELECT, type StaffRoleFilter } from '@/lib/hpp-staff'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, ctx: Ctx) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const detail = await getStaffDetail(id)
    return NextResponse.json({
      user: detail.user,
      sessions: detail.sessions,
      recentActions: detail.recentActions,
    })
  } catch (e) {
    return errorResponse(e)
  }
}

const patchSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  email: z.string().email().optional(),
  phone: z.string().max(30).optional(),
  role: z.enum(['ADMIN', 'COMMERCIAL', 'OPERATIONS']).optional(),
})

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Champs invalides' }, { status: 400 })
    const user = await updateStaff(
      { sub: g.session.sub, role: g.session.role },
      id,
      { ...parsed.data, role: parsed.data.role as StaffRoleFilter | undefined },
    )
    return NextResponse.json({ ok: true, user })
  } catch (e) {
    return errorResponse(e)
  }
}

/** GET n'expose jamais le hash — STAFF_SELECT garantit l'absence de passwordHash/totpSecret. */
export type StaffDetailResponse = {
  user: Record<keyof typeof STAFF_SELECT, unknown>
  sessions: { id: string; createdAt: Date; expiresAt: Date; scope: string }[]
  recentActions: { id: string; action: string; entity: string; entityId: string | null; createdAt: Date }[]
}
