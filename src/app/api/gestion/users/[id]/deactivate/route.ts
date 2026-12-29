/**
 * Désactivation staff (ADMIN) — Phase 7.5 GAP-ADMIN-1.
 * Protections : SELF_DEACTIVATION_FORBIDDEN, LAST_ADMIN_PROTECTION.
 * tokenVersion++ + révocation de tous les refresh tokens (interdit 10).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { deactivateStaff } from '@/lib/hpp-staff'

export const dynamic = 'force-dynamic'

const schema = z.object({ reason: z.string().min(3).max(500) })

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Motif requis (3-500 caractères)' }, { status: 400 })
    }
    const user = await deactivateStaff({ sub: g.session.sub, role: g.session.role }, id, parsed.data.reason)
    return NextResponse.json({ ok: true, user })
  } catch (e) {
    return errorResponse(e)
  }
}
