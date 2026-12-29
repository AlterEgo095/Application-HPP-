/** Tâches d'un client (Phase 2 §3.8) : GET triées (retard→aujourd'hui→à venir→faites) + POST création. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { sortFollowUps } from '@/lib/hpp-followup'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const status = req.nextUrl.searchParams.get('status') ?? undefined
  const rows = await db.followUp.findMany({
    where: { clientId: id, ...(status ? { status } : {}) },
    orderBy: { dueAt: 'asc' },
    take: 200,
    select: {
      id: true, title: true, description: true, dueAt: true, status: true, completedAt: true, completedBy: true,
      assignee: { select: { id: true, name: true } }, createdAt: true,
    },
  })
  const items = sortFollowUps(rows).map((f) => ({
    ...f,
    dueAt: f.dueAt.toISOString(),
    createdAt: f.createdAt.toISOString(),
    completedAt: f.completedAt?.toISOString() ?? null,
  }))
  return NextResponse.json({ items })
}

const createSchema = z.object({
  title: z.string().min(1).max(100),
  description: z.string().max(500).optional().or(z.literal('')),
  dueAt: z.string().datetime({ offset: true }).or(z.string().min(10)),
  assigneeId: z.string().min(1),
})

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const d = parsed.data
  const client = await db.client.findUnique({ where: { id }, select: { id: true } })
  if (!client) return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })
  const dueAt = new Date(d.dueAt)
  if (Number.isNaN(dueAt.getTime())) return NextResponse.json({ error: 'Échéance invalide' }, { status: 400 })
  const assignee = await db.user.findUnique({ where: { id: d.assigneeId }, select: { id: true, isActive: true } })
  if (!assignee || !assignee.isActive) return NextResponse.json({ error: 'Assigné introuvable' }, { status: 400 })
  const f = await db.followUp.create({
    data: {
      clientId: id, assigneeId: d.assigneeId, title: d.title.trim(),
      description: d.description?.trim() || null, dueAt, createdBy: g.session.sub,
    },
  })
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'FOLLOWUP_CREATED',
    entity: 'FollowUp', entityId: f.id, ip: g.ip, meta: { clientId: id, assigneeId: d.assigneeId, dueAt: dueAt.toISOString() },
  })
  return NextResponse.json({ ok: true, id: f.id })
}
