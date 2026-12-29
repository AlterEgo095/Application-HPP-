/** Tags d'un client (Phase 2 §3.7) : GET + POST ajout. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { addTagToClient } from '@/lib/hpp-tags'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const items = await db.clientTag.findMany({
    where: { clientId: id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, tag: true, color: true, createdAt: true },
  })
  return NextResponse.json({ items })
}

const createSchema = z.object({
  tag: z.string().min(1).max(40),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#0B5FFF'),
})

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const client = await db.client.findUnique({ where: { id }, select: { id: true, name: true } })
  if (!client) return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })
  const d = parsed.data
  try {
    const row = await addTagToClient(id, d.tag, d.color, g.session.sub)
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_TAG_ADDED',
      entity: 'ClientTag', entityId: row.id, ip: g.ip, meta: { clientId: id, tag: d.tag },
    })
    return NextResponse.json({ ok: true, tag: row })
  } catch (e) {
    if (e instanceof Error && e.message === 'TAG_INVALIDE') {
      return NextResponse.json({ error: 'Tag invalide (vide ou trop long)' }, { status: 400 })
    }
    throw e
  }
}
