/**
 * Phase 8B-2 — API groupage [id] : GET (staff — détail avec membres actifs +
 * colis + client) + PATCH (ADMIN + OPERATIONS — champs + transition statut).
 * Transition vers CLOSED pose closedAt + notifie les clients (membres visibles).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { getGroup, updateGroup } from '@/lib/hpp-containers'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const group = await getGroup(id)
    return NextResponse.json({ group })
  } catch (e) {
    return errorResponse(e)
  }
}

const patchSchema = z.object({
  name: z.string().min(3).max(120).optional(),
  notes: z.string().max(500).optional().nullable(),
  containerId: z.string().max(64).optional().nullable(),
  status: z.enum(['PLANNED', 'LOADING', 'DEPARTED', 'ARRIVED', 'UNSTUFFING', 'CLOSED']).optional(),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'OPERATIONS'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const group = await updateGroup(id, parsed.data, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, group })
  } catch (e) {
    return errorResponse(e)
  }
}
