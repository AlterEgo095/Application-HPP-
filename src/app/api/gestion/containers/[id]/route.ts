/**
 * Phase 8B-2 — API conteneur [id] : GET (staff) + PATCH (ADMIN + OPERATIONS).
 * PATCH = champs descriptifs + transition statut linéaire (service 400 sinon).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { getContainer, updateContainer } from '@/lib/hpp-containers'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const container = await getContainer(id)
    return NextResponse.json({ container })
  } catch (e) {
    return errorResponse(e)
  }
}

const patchSchema = z.object({
  seal: z.string().max(30).optional().nullable(),
  size: z.enum(['20DV', '40DV', '40HC', 'LCL']).optional(),
  carrier: z.string().max(80).optional().nullable(),
  vessel: z.string().max(80).optional().nullable(),
  originPort: z.string().max(80).optional().nullable(),
  destPort: z.string().max(80).optional().nullable(),
  etdAt: z.string().optional().nullable(),
  etaAt: z.string().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  status: z.enum(['PLANNED', 'IN_TRANSIT', 'ARRIVED', 'CLOSED']).optional(),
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
    const container = await updateContainer(id, parsed.data, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, container })
  } catch (e) {
    return errorResponse(e)
  }
}
