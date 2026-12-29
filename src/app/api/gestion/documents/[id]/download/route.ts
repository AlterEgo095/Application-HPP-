/** Staff : téléchargement streamé + audit DOC_DOWNLOAD — jamais de statique nginx (§2.4). */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { readDocumentFile, downloadFilename } from '@/lib/hpp-document-service'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const doc = await db.document.findFirst({ where: { id } })
    if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Document introuvable')

    const buf = readDocumentFile(doc.path)
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'DOC_DOWNLOAD',
      entity: 'Document', entityId: doc.id, ip: req.headers.get('x-forwarded-for') ?? undefined,
      meta: { clientId: doc.clientId, docType: doc.docType },
    })
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': doc.mimeType,
        'Content-Length': String(buf.byteLength),
        'Content-Disposition': `attachment; filename="${downloadFilename(doc)}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
