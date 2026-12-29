/** Archivage en masse (Phase 2 §3.11) — max 100, raison obligatoire, audit CLIENT_BULK_ARCHIVED. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'
const MAX_BATCH = 100

const schema = z.object({
  clientIds: z.array(z.string()).min(1).max(MAX_BATCH),
  reason: z.string().min(3).max(500),
})

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    if (parsed.error.flatten().fieldErrors.clientIds?.[0]?.includes('100')) {
      return NextResponse.json({ error: `Max ${MAX_BATCH} clients par opération` }, { status: 400 })
    }
    return NextResponse.json({ error: 'Requête invalide (raison obligatoire)' }, { status: 400 })
  }
  const { clientIds, reason } = parsed.data
  const now = new Date()
  const res = await db.client.updateMany({
    where: { id: { in: clientIds }, archivedAt: null },
    data: { archivedAt: now, archivedBy: g.session.sub },
  })
  if (res.count > 0) {
    await db.clientNote.createMany({
      data: clientIds.map((id) => ({
        clientId: id, authorId: g.session.sub, type: 'OTHER',
        content: `Archivé en masse : ${reason}`,
      })),
    })
  }
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_BULK_ARCHIVED',
    entity: 'Client', entityId: undefined, ip: g.ip, meta: { count: res.count, reason },
  })
  return NextResponse.json({ applied: res.count, failed: clientIds.length - res.count, errors: [] })
}
