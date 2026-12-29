/** Retrait de tag en masse (Phase 2 §3.11) — max 100, audit CLIENT_BULK_TAGGED. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'
const MAX_BATCH = 100

const schema = z.object({
  clientIds: z.array(z.string()).min(1).max(MAX_BATCH),
  tag: z.string().min(1).max(40),
})

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    if (parsed.error.flatten().fieldErrors.clientIds?.[0]?.includes('100')) {
      return NextResponse.json({ error: `Max ${MAX_BATCH} clients par opération` }, { status: 400 })
    }
    return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
  }
  const { clientIds, tag } = parsed.data
  const res = await db.clientTag.deleteMany({
    where: { clientId: { in: clientIds }, tag },
  })
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_BULK_TAGGED',
    entity: 'Client', entityId: undefined, ip: g.ip, meta: { removed: res.count, tag },
  })
  return NextResponse.json({ applied: res.count, failed: 0, errors: [] })
}
