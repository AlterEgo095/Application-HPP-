/** PATCH/DELETE tâche (Phase 2 §3.8) — édition, annulation soft. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { cancelFollowUp } from '@/lib/hpp-soft-delete'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({
  title: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional().or(z.literal('')),
  dueAt: z.string().min(10).optional(),
  assigneeId: z.string().min(1).optional(),
  status: z.enum(['PENDING', 'CANCELLED']).optional(),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const f = await db.followUp.findUnique({ where: { id } })
  if (!f) return NextResponse.json({ error: 'Tâche introuvable' }, { status: 404 })
  const d = parsed.data
  let dueAt: Date | undefined
  if (d.dueAt) {
    dueAt = new Date(d.dueAt)
    if (Number.isNaN(dueAt.getTime())) return NextResponse.json({ error: 'Échéance invalide' }, { status: 400 })
  }
  await db.followUp.update({
    where: { id },
    data: {
      ...(d.title !== undefined ? { title: d.title.trim() } : {}),
      ...(d.description !== undefined ? { description: d.description.trim() || null } : {}),
      ...(dueAt ? { dueAt } : {}),
      ...(d.assigneeId !== undefined ? { assigneeId: d.assigneeId } : {}),
      ...(d.status !== undefined ? { status: d.status } : {}),
    },
  })
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role,
    action: d.status === 'CANCELLED' ? 'FOLLOWUP_CANCELLED' : 'FOLLOWUP_UPDATED',
    entity: 'FollowUp', entityId: id, ip: g.ip, meta: { clientId: f.clientId, fields: Object.keys(d) },
  })
  return NextResponse.json({ ok: true })
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const f = await db.followUp.findUnique({ where: { id } })
  if (!f) return NextResponse.json({ error: 'Tâche introuvable' }, { status: 404 })
  await cancelFollowUp(id)
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'FOLLOWUP_CANCELLED',
    entity: 'FollowUp', entityId: id, ip: g.ip, meta: { clientId: f.clientId },
  })
  return NextResponse.json({ ok: true })
}
