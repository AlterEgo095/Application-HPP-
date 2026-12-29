/** Marquer une tâche faite (Phase 2 §3.8). */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { completeFollowUp } from '@/lib/hpp-followup'

export const dynamic = 'force-dynamic'

export async function PATCH(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const f = await db.followUp.findUnique({ where: { id } })
  if (!f) return NextResponse.json({ error: 'Tâche introuvable' }, { status: 404 })
  if (f.status === 'DONE') return NextResponse.json({ ok: true, already: true })
  await completeFollowUp(id, g.session.sub)
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'FOLLOWUP_COMPLETED',
    entity: 'FollowUp', entityId: id, ip: g.ip, meta: { clientId: f.clientId },
  })
  return NextResponse.json({ ok: true })
}
