/**
 * Phase 6.5 (Gap 3) — upload d'une pièce jointe de message (CLIENT).
 * Même pipeline que les documents Phase 4 : magic bytes, UUID, ClamAV, tailles
 * (5 Mo image / 10 Mo PDF). Le doc est créé MESSAGE_ATTACHMENT, non rattaché —
 * la liaison se fait à l'envoi du message (postMessage, isolation vérifiée).
 */
import { NextResponse, type NextRequest } from 'next/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { uploadDocument } from '@/lib/hpp-document-service'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) throw new HttpError(400, 'VALIDATION', 'Fichier manquant')

    const data = new Uint8Array(await file.arrayBuffer())
    const doc = await uploadDocument({
      clientId: g.session.clientId,
      docType: 'MESSAGE_ATTACHMENT',
      data,
      originalName: file.name,
      uploadedById: g.session.session.sub,
      isInternal: false,
    })
    await writeAuditLog({
      actorId: g.session.session.sub, actorRole: 'CLIENT', action: 'DOC_UPLOAD',
      entity: 'Document', entityId: doc.id, meta: { docType: 'MESSAGE_ATTACHMENT', sizeBytes: doc.sizeBytes, clientId: g.session.clientId },
    })
    return NextResponse.json({
      ok: true,
      attachment: { id: doc.id, title: doc.title, mimeType: doc.mimeType, sizeBytes: doc.sizeBytes },
    }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
