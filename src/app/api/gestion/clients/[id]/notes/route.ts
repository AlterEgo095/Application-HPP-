/** Notes internes d'un client (Phase 2 §3.6) : GET liste (épinglées d'abord) + POST création. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { listNotes, isValidNoteType } from '@/lib/hpp-notes'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const page = Math.max(parseInt(req.nextUrl.searchParams.get('page') ?? '1', 10) || 1, 1)
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '20', 10) || 20, 50)
  const items = await listNotes(id, page, limit)
  return NextResponse.json({ items })
}

const createSchema = z.object({
  type: z.string().refine(isValidNoteType, 'Type de note invalide'),
  content: z.string().min(1).max(2000),
  pinned: z.boolean().default(false),
})

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const client = await db.client.findUnique({ where: { id }, select: { id: true } })
  if (!client) return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })
  const d = parsed.data
  const note = await db.clientNote.create({
    data: { clientId: id, authorId: g.session.sub, type: d.type, content: d.content.trim(), pinned: d.pinned },
  })
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_NOTE_CREATED',
    entity: 'ClientNote', entityId: note.id, ip: g.ip, meta: { clientId: id, type: d.type },
  })
  return NextResponse.json({ ok: true, id: note.id })
}
