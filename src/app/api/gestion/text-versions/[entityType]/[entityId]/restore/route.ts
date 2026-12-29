/**
 * Phase 8E-2 — POST /api/gestion/text-versions/[entityType]/[entityId]/restore :
 * restaure une version → crée une NOUVELLE version (jamais de réécriture
 * d'historique) puis réapplique le contenu sur l'entité cible (champ mutable).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { restoreTextVersion, isTextVersionEntityType } from '@/lib/hpp-text-templates'
import { sanitizeRichText } from '@/lib/hpp-document-templates'

export const dynamic = 'force-dynamic'

const restoreSchema = z.object({
  field: z.enum(['notesPublic', 'notesInternal', 'content']),
  version: z.number().int().positive(),
})

export async function POST(req: NextRequest, ctx: { params: Promise<{ entityType: string; entityId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { entityType, entityId } = await ctx.params
    const parsed = restoreSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const { field, version } = parsed.data
    if (!isTextVersionEntityType(entityType)) {
      throw new HttpError(400, 'ENTITY_TYPE_INVALID', 'Type d\u2019entité invalide')
    }
    const actor = { sub: g.session.sub, role: g.session.role }
    const restored = await restoreTextVersion(entityType, entityId, field, version, actor)
    // Réapplication sur l'entité cible — uniquement si le champ est encore mutable
    // (devis/facture DRAFT, commande PENDING|CONFIRMED, note non archivée).
    // Le contenu restauré provient de l'historique (déjà sanitizé à l'écriture) ;
    // ceinture serveur re-sanitize par sécurité.
    const content = sanitizeRichText(restored.content)
    let applied = false
    if (entityType === 'QUOTE') {
      const r = await db.quote.updateMany({ where: { id: entityId, status: 'DRAFT' }, data: { notesPublic: content } })
      applied = r.count > 0
    } else if (entityType === 'INVOICE') {
      const r = await db.invoice.updateMany({ where: { id: entityId, status: 'DRAFT' }, data: { notesPublic: content } })
      applied = r.count > 0
    } else if (entityType === 'ORDER') {
      const r = await db.order.updateMany({ where: { id: entityId, status: { in: ['PENDING', 'CONFIRMED'] } }, data: { notesPublic: content } })
      applied = r.count > 0
    } else if (entityType === 'CLIENT_NOTE') {
      const r = await db.clientNote.updateMany({ where: { id: entityId, archivedAt: null }, data: { content } })
      applied = r.count > 0
    }
    return NextResponse.json({ ok: true, content, newVersion: restored.newVersion, applied })
  } catch (e) {
    return errorResponse(e)
  }
}
