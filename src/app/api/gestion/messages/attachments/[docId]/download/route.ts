/** Phase 6.5 (Gap 3) — téléchargement PJ de message côté STAFF (withGestion). */
import { NextResponse, type NextRequest } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { readDocumentFile, downloadFilename } from '@/lib/hpp-document-service'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ docId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { docId } = await ctx.params
    const doc = await db.document.findFirst({
      where: { id: docId, archivedAt: null, docType: 'MESSAGE_ATTACHMENT' },
      include: { message: { select: { id: true, threadId: true } } },
    })
    if (!doc) {
      return NextResponse.json({ error: 'NOT_FOUND', message: 'Pièce jointe introuvable' }, { status: 404 })
    }
    const buf = readDocumentFile(doc.path)
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'PORTAL_MSG_ATTACHMENT_ACCESS',
      entity: 'Document', entityId: doc.id, meta: { messageId: doc.messageId, scope: 'GESTION' },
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
