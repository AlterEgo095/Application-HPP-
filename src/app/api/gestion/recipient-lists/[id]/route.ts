/** Phase 8C (D-P8C-6) — GET + PATCH + DELETE (soft) /api/gestion/recipient-lists/[id].
 *  Jamais de hard delete : DELETE pose deletedAt (interdit global soft-delete only). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { db } from '@/lib/db'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).optional(),
  clientIds: z.array(z.string().trim().min(1)).min(1).optional(),
})

async function findActive(id: string) {
  return db.savedRecipientList.findFirst({ where: { id, deletedAt: null } })
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await params
  const list = await findActive(id)
  if (!list) return NextResponse.json({ error: 'Liste introuvable' }, { status: 404 })
  let clientIds: string[] = []
  try {
    const parsed: unknown = JSON.parse(list.clientIds)
    if (Array.isArray(parsed)) clientIds = parsed.filter((x): x is string => typeof x === 'string')
  } catch {
    clientIds = []
  }
  return NextResponse.json({ item: { ...list, clientIds, count: clientIds.length } })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await params
  const list = await findActive(id)
  if (!list) return NextResponse.json({ error: 'Liste introuvable' }, { status: 404 })
  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  }
  const data: { name?: string; description?: string; clientIds?: string } = {}
  if (parsed.data.name !== undefined) data.name = parsed.data.name
  if (parsed.data.description !== undefined) data.description = parsed.data.description
  let count: number | undefined
  if (parsed.data.clientIds !== undefined) {
    const valid = await db.client.findMany({
      where: { id: { in: parsed.data.clientIds }, status: 'ACTIVE', archivedAt: null },
      select: { id: true },
    })
    if (valid.length === 0) return NextResponse.json({ error: 'Aucun client actif valide dans la liste' }, { status: 400 })
    data.clientIds = JSON.stringify(valid.map((c) => c.id))
    count = valid.length
  }
  const updated = await db.savedRecipientList.update({ where: { id }, data })
  await writeAuditLog({
    actorId: g.session.sub,
    actorRole: g.session.role,
    action: 'RECIPIENT_LIST_UPDATED',
    entity: 'SavedRecipientList',
    entityId: id,
    meta: { fields: Object.keys(parsed.data) },
  })
  return NextResponse.json({ ok: true, item: { ...updated, count: count ?? undefined } })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await params
  const list = await findActive(id)
  if (!list) return NextResponse.json({ error: 'Liste introuvable' }, { status: 404 })
  await db.savedRecipientList.update({ where: { id }, data: { deletedAt: new Date() } })
  await writeAuditLog({
    actorId: g.session.sub,
    actorRole: g.session.role,
    action: 'RECIPIENT_LIST_SOFT_DELETED',
    entity: 'SavedRecipientList',
    entityId: id,
    meta: { name: list.name },
  })
  return NextResponse.json({ ok: true })
}
