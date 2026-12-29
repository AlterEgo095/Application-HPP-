/**
 * Portail : téléchargement d'un document — double verrou (§2.4) :
 * withClientScope (clientId de session) + isInternal=false + non-archivé.
 * Audit PORTAL_DOC_ACCESS systématique (succession ou tentative).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { readDocumentFile, downloadFilename } from '@/lib/hpp-document-service'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    // Scope strict : clientId de session (jamais du body/query) + non-internal + non-archivé
    const doc = await db.document.findFirst({
      where: { id, clientId: g.session.clientId, isInternal: false, archivedAt: null },
    })
    if (!doc) {
      await writeAuditLog({
        actorId: g.session.session.sub,
        actorRole: 'CLIENT',
        action: 'SCOPE_VIOLATION',
        entity: 'Document',
        entityId: id,
        meta: { clientId: g.session.clientId, attempted: 'DOWNLOAD' },
      })
      throw new HttpError(403, 'FORBIDDEN', 'Document introuvable ou accès refusé')
    }

    const buf = readDocumentFile(doc.path)
    await writeAuditLog({
      actorId: g.session.session.sub,
      actorRole: 'CLIENT',
      action: 'PORTAL_DOC_ACCESS',
      entity: 'Document',
      entityId: doc.id,
      meta: { docType: doc.docType, clientId: g.session.clientId },
    })
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': doc.mimeType,
        'Content-Length': String(buf.byteLength),
        'Content-Disposition': `inline; filename="${downloadFilename(doc)}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
