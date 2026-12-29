/** DELETE tag d'un client (Phase 2 §3.7) — retrait avec audit. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string; tagId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id, tagId } = await ctx.params
  const row = await db.clientTag.findUnique({ where: { id: tagId } })
  if (!row || row.clientId !== id) return NextResponse.json({ error: 'Tag introuvable' }, { status: 404 })
  await db.clientTag.delete({ where: { id: tagId } })
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_TAG_REMOVED',
    entity: 'ClientTag', entityId: tagId, ip: g.ip, meta: { clientId: id, tag: row.tag },
  })
  return NextResponse.json({ ok: true })
}
