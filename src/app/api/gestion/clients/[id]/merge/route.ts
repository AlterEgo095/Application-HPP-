/** Fusion de clients (Phase 2 §3.9) — POST fusion atomique ; ADMIN/COMMERCIAL uniquement. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { mergeClients, MergeError, countMergeableEntities } from '@/lib/hpp-client-merge'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

/** GET : comparaison avant fusion (aperçu des counts des deux fiches). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const client = await db.client.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, phone: true, address: true, nif: true, rccm: true, status: true, archivedAt: true },
  })
  if (!client) return NextResponse.json({ error: 'Client introuvable' }, { status: 404 })
  const counts = await countMergeableEntities(id)
  return NextResponse.json({ client, counts })
}

const mergeSchema = z.object({
  secondaryClientId: z.string().min(1),
  primaryChoice: z.enum(['current', 'other']),
  reason: z.string().min(10).max(500),
})

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const parsed = mergeSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Requête invalide', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const { secondaryClientId, primaryChoice, reason } = parsed.data

  // primaryChoice : 'current' = la fiche consultée absorbe le secondaire ;
  // 'other' = on absorbe la fiche consultée dans le secondaire (inversion).
  const primaryClientId = primaryChoice === 'current' ? id : secondaryClientId
  const actualSecondaryId = primaryChoice === 'current' ? secondaryClientId : id

  try {
    const res = await mergeClients({
      primaryClientId,
      secondaryClientId: actualSecondaryId,
      mergedBy: g.session.sub,
      reason,
    })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_MERGED',
      entity: 'ClientMergeLog', entityId: res.mergeLogId, ip: g.ip,
      meta: { primaryClientId, secondaryClientId: actualSecondaryId, counts: res.migratedCounts },
    })
    return NextResponse.json({ ok: true, primaryClientId, mergeLogId: res.mergeLogId, migratedCounts: res.migratedCounts })
  } catch (e) {
    if (e instanceof MergeError) {
      return NextResponse.json({ error: e.code, message: e.message }, { status: e.code === 'REASON_TOO_SHORT' ? 400 : 409 })
    }
    throw e
  }
}
