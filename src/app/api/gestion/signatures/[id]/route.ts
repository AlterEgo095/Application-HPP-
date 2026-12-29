/**
 * Phase 8A — Signature par id.
 * DELETE : archivage (ADMIN) — isActive=false, le fichier scellé est CONSERVÉ
 *          (jamais de hard delete — traçabilité légale).
 * Les templates référençant une signature archivée retombent sans signature
 * (resolveDocumentContext ignore les signatures inactives).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const sig = await db.documentSignature.findUnique({ where: { id } })
    if (!sig) throw new HttpError(404, 'NOT_FOUND', 'Signature introuvable')
    if (!sig.isActive) throw new HttpError(400, 'ALREADY_ARCHIVED', 'Signature déjà archivée')
    const updated = await db.documentSignature.update({ where: { id }, data: { isActive: false } })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'SIGNATURE_ARCHIVED', entity: 'DocumentSignature', entityId: id,
      meta: { name: sig.name, sha256: sig.imageHash },
    })
    return NextResponse.json({ ok: true, signature: updated })
  } catch (e) {
    return errorResponse(e)
  }
}
