/**
 * Phase 8B-2 — API membre [memberId] : PATCH (ADMIN + OPERATIONS).
 * { clientVisible } → toggle visibilité connexion · { remove: true } →
 * soft-remove (removedAt, ré-ajout possible — jamais de hard delete).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { updateGroupMember } from '@/lib/hpp-containers'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({
  clientVisible: z.boolean().optional(),
  remove: z.boolean().optional(),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string; memberId: string }> }) {
  const g = await withGestion(['ADMIN', 'OPERATIONS'])
  if (!g.ok) return g.res
  try {
    const { id, memberId } = await ctx.params
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const member = await updateGroupMember(id, memberId, parsed.data, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, member })
  } catch (e) {
    return errorResponse(e)
  }
}
