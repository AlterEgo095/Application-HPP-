/** Ajout de tag en masse (Phase 2 §3.11) — max 100, audit CLIENT_BULK_TAGGED. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { addTagToClient, normalizeTag } from '@/lib/hpp-tags'

export const dynamic = 'force-dynamic'
const MAX_BATCH = 100

const schema = z.object({
  clientIds: z.array(z.string()).min(1).max(MAX_BATCH),
  tag: z.string().min(1).max(40),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#0B5FFF'),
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
  const { clientIds, tag, color } = parsed.data
  let applied = 0
  for (const id of clientIds) {
    try {
      await addTagToClient(id, normalizeTag(tag), color, g.session.sub)
      applied++
    } catch {
      // client disparu entre-temps : compté comme failed
    }
  }
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_BULK_TAGGED',
    entity: 'Client', entityId: undefined, ip: g.ip, meta: { count: applied, tag, color },
  })
  return NextResponse.json({ applied, failed: clientIds.length - applied, errors: [] })
}
