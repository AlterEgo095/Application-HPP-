/** Phase 8C (D-P8C-6) — GET + POST /api/gestion/recipient-lists : listes de diffusion
 *  sauvegardées (cible GROUP du wizard). RBAC : ADMIN + COMMERCIAL. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { db } from '@/lib/db'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

const createSchema = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(80),
  description: z.string().trim().max(300).optional(),
  clientIds: z.array(z.string().trim().min(1)).min(1, 'Au moins un client'),
})

export async function GET() {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const items = await db.savedRecipientList.findMany({
    where: { deletedAt: null },
    orderBy: { updatedAt: 'desc' },
    include: { creator: { select: { id: true, name: true } } },
  })
  return NextResponse.json({
    items: items.map((l) => {
      let clientIds: string[] = []
      try {
        const parsed: unknown = JSON.parse(l.clientIds)
        if (Array.isArray(parsed)) clientIds = parsed.filter((x): x is string => typeof x === 'string')
      } catch {
        clientIds = []
      }
      return { ...l, clientIds, count: clientIds.length }
    }),
  })
}

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  }
  // Canonicalisation : uniquement des clients réellement actifs et non-archivés
  const valid = await db.client.findMany({
    where: { id: { in: parsed.data.clientIds }, status: 'ACTIVE', archivedAt: null },
    select: { id: true },
  })
  if (valid.length === 0) {
    return NextResponse.json({ error: 'Aucun client actif valide dans la liste' }, { status: 400 })
  }
  const created = await db.savedRecipientList.create({
    data: {
      name: parsed.data.name,
      description: parsed.data.description,
      clientIds: JSON.stringify(valid.map((c) => c.id)),
      createdBy: g.session.sub,
    },
  })
  await writeAuditLog({
    actorId: g.session.sub,
    actorRole: g.session.role,
    action: 'RECIPIENT_LIST_CREATED',
    entity: 'SavedRecipientList',
    entityId: created.id,
    meta: { name: created.name, count: valid.length },
  })
  return NextResponse.json({ ok: true, item: { ...created, count: valid.length }, filtered: parsed.data.clientIds.length - valid.length })
}
