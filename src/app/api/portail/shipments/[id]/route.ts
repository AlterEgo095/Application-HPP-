/** Détail expédition (ownership strict : 403 + audit si hors scope) — events publics uniquement (Phase 4). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const shipment = await db.shipment.findFirst({
    where: { clientId: g.session.clientId, OR: [{ id }, { trackingId: id }] },
    include: {
      // Phase 4 : événements internes (isPublic=false) JAMAIS exposés au portail
      events: { where: { isPublic: true }, orderBy: { createdAt: 'asc' } },
      // documents non-internes et non-archivés uniquement
      documents: { where: { isInternal: false, archivedAt: null } },
    },
  })
  if (!shipment) {
    // soit inconnu, soit appartient à un autre client — même réponse + audit
    await writeAuditLog({
      actorId: g.session.session.sub,
      actorRole: 'CLIENT',
      action: 'SCOPE_VIOLATION',
      entity: 'Shipment',
      entityId: id,
    })
    return NextResponse.json({ error: 'Expédition introuvable ou accès refusé' }, { status: 403 })
  }
  return NextResponse.json({ shipment })
}
