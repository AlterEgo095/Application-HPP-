/** PATCH/DELETE note interne (Phase 2 §3.6) — édition, pin, soft delete. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { isValidNoteType } from '@/lib/hpp-notes'
import { softDeleteNote } from '@/lib/hpp-soft-delete'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({
  type: z.string().refine(isValidNoteType, 'Type de note invalide').optional(),
  content: z.string().min(1).max(2000).optional(),
  pinned: z.boolean().optional(),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const note = await db.clientNote.findUnique({ where: { id } })
  if (!note || note.archivedAt) return NextResponse.json({ error: 'Note introuvable' }, { status: 404 })
  const d = parsed.data
  await db.clientNote.update({
    where: { id },
    data: {
      ...(d.type ? { type: d.type } : {}),
      ...(d.content !== undefined ? { content: d.content.trim() } : {}),
      ...(d.pinned !== undefined ? { pinned: d.pinned } : {}),
    },
  })
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_NOTE_UPDATED',
    entity: 'ClientNote', entityId: id, ip: g.ip, meta: { clientId: note.clientId, fields: Object.keys(d) },
  })
  return NextResponse.json({ ok: true })
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const note = await db.clientNote.findUnique({ where: { id } })
  if (!note || note.archivedAt) return NextResponse.json({ error: 'Note introuvable' }, { status: 404 })
  await softDeleteNote(id)
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_NOTE_DELETED',
    entity: 'ClientNote', entityId: id, ip: g.ip, meta: { clientId: note.clientId },
  })
  return NextResponse.json({ ok: true })
}
