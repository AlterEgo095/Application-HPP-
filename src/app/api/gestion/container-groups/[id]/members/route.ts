/**
 * Phase 8B-2 — API membres : POST = ajouter un colis au groupage.
 * ADMIN + OPERATIONS (D-P8B-7). Contrôles service : groupe non CLOSED/archivé,
 * colis non annulé/livré, 1 seul groupe actif (409 SHIPMENT_ALREADY_GROUPED).
 * Notification client si membre visible (notifySafe).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { addGroupMember } from '@/lib/hpp-containers'

export const dynamic = 'force-dynamic'

const addSchema = z.object({
  shipmentId: z.string().min(1).max(64),
  clientVisible: z.boolean().optional(),
})

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'OPERATIONS'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = addSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const member = await addGroupMember(id, parsed.data.shipmentId, { clientVisible: parsed.data.clientVisible }, {
      sub: g.session.sub,
      role: g.session.role,
    })
    return NextResponse.json({ ok: true, member }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
