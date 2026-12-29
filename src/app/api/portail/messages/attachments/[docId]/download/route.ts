/**
 * Phase 6.5 (Gap 3) — téléchargement d'une pièce jointe de message (CLIENT).
 * Triple vérification d'isolation :
 *  1. withClientScope (session CLIENT)
 *  2. doc.clientId === session clientId
 *  3. doc.rattaché à un Message dont le thread appartient au client de la session
 * Audit : PORTAL_MSG_ATTACHMENT_ACCESS (ou SCOPE_VIOLATION si tentative hors périmètre).
 */
import { NextResponse, type NextRequest } from 'next/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { readDocumentFile, downloadFilename } from '@/lib/hpp-document-service'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ docId: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { docId } = await ctx.params
    const doc = await db.document.findFirst({
      where: { id: docId, archivedAt: null, docType: 'MESSAGE_ATTACHMENT', isInternal: false },
      include: { message: { include: { thread: { select: { clientId: true } } } } },
    })
    if (!doc || doc.clientId !== g.session.clientId || doc.message?.thread.clientId !== g.session.clientId) {
      await writeAuditLog({
        actorId: g.session.session.sub, actorRole: 'CLIENT', action: 'SCOPE_VIOLATION',
        entity: 'Document', entityId: docId, meta: { reason: 'PORTAL_MSG_ATTACHMENT' },
      })
      return NextResponse.json({ error: 'FORBIDDEN', message: 'Accès refusé' }, { status: 403 })
    }
    const buf = readDocumentFile(doc.path)
    await writeAuditLog({
      actorId: g.session.session.sub, actorRole: 'CLIENT', action: 'PORTAL_MSG_ATTACHMENT_ACCESS',
      entity: 'Document', entityId: doc.id, meta: { messageId: doc.messageId, sizeBytes: doc.sizeBytes },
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
