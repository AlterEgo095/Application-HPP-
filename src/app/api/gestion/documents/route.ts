/**
 * Staff : documents — GET liste (filtres client/shipment/docType, soft-deleted exclus)
 * + POST upload multipart (magic bytes + UUID + ClamAV + audit DOC_UPLOAD).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { uploadDocument, DOC_TYPES } from '@/lib/hpp-document-service'

export const dynamic = 'force-dynamic'

const listSchema = z.object({
  clientId: z.string().optional(),
  shipmentId: z.string().optional(),
  docType: z.string().optional(),
})

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const parsed = listSchema.safeParse({
      clientId: sp.get('clientId') ?? undefined,
      shipmentId: sp.get('shipmentId') ?? undefined,
      docType: sp.get('docType') ?? undefined,
    })
    const page = Math.max(1, Number(sp.get('page') ?? 1) || 1)
    const limit = Math.min(50, Math.max(1, Number(sp.get('limit') ?? 20) || 20))

    const where = {
      archivedAt: null,
      ...(parsed.success && parsed.data.clientId ? { clientId: parsed.data.clientId } : {}),
      ...(parsed.success && parsed.data.shipmentId ? { shipmentId: parsed.data.shipmentId } : {}),
      ...(parsed.success && parsed.data.docType && parsed.data.docType !== 'ALL' ? { docType: parsed.data.docType } : {}),
    }

    const [items, total] = await Promise.all([
      db.document.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          client: { select: { id: true, name: true } },
          shipment: { select: { id: true, number: true } },
        },
      }),
      db.document.count({ where }),
    ])
    return NextResponse.json({ items, total, page, limit })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) throw new HttpError(400, 'VALIDATION', 'Fichier manquant')

    const clientId = String(form.get('clientId') ?? '')
    if (!clientId) throw new HttpError(400, 'VALIDATION', 'clientId requis')
    const client = await db.client.findUnique({ where: { id: clientId }, select: { id: true } })
    if (!client) throw new HttpError(404, 'CLIENT_NOT_FOUND', 'Client introuvable')

    const docType = String(form.get('docType') ?? 'OTHER')
    if (!(DOC_TYPES as readonly string[]).includes(docType)) {
      throw new HttpError(400, 'INVALID_DOC_TYPE', `Type invalide : ${docType}`)
    }
    const shipmentId = String(form.get('shipmentId') ?? '') || undefined
    if (shipmentId) {
      const shipment = await db.shipment.findUnique({ where: { id: shipmentId }, select: { id: true } })
      if (!shipment) throw new HttpError(404, 'NOT_FOUND', 'Expédition introuvable')
    }

    const data = new Uint8Array(await file.arrayBuffer())
    const doc = await uploadDocument({
      clientId,
      docType: docType as (typeof DOC_TYPES)[number],
      data,
      originalName: file.name,
      shipmentId,
      isInternal: String(form.get('isInternal') ?? '') === 'true',
      uploadedById: g.session.sub,
    })

    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'DOC_UPLOAD',
      entity: 'Document', entityId: doc.id, meta: { docType, sizeBytes: doc.sizeBytes, clientId },
    })
    return NextResponse.json({ ok: true, document: doc }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
