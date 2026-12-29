/**
 * Phase 8A — Templates de documents.
 * GET  : liste (staff) + map des templates ACTIFS par docType (bandeau émission).
 * POST : création (ADMIN) — status DRAFT ou ACTIVE (1 actif/docType imposé).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import {
  DOC_TYPES,
  parseTemplateLayout,
  sanitizeTemplateHtml,
  resolveSealedLogo,
  type DocType,
} from '@/lib/hpp-document-templates'

export const dynamic = 'force-dynamic'

const NAME_RE = /^.{1,80}$/

function validateDocType(v: unknown): DocType {
  if (typeof v === 'string' && (DOC_TYPES as readonly string[]).includes(v)) return v as DocType
  throw new HttpError(400, 'DOC_TYPE_INVALID', `docType doit valoir : ${DOC_TYPES.join(', ')}`)
}

/** Valide signatureId/logoUrl/HTML et renvoie les champs prêts pour la DB. */
async function validateTemplateFields(body: Record<string, unknown>) {
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!NAME_RE.test(name)) throw new HttpError(400, 'NAME_INVALID', 'Nom : 1 à 80 caractères')
  const docType = validateDocType(body.docType)
  const layout = parseTemplateLayout(typeof body.layout === 'string' ? body.layout : JSON.stringify(body.layout ?? {}))

  let signatureId: string | null = null
  if (body.signatureId) {
    const sig = await db.documentSignature.findFirst({ where: { id: String(body.signatureId), isActive: true } })
    if (!sig) throw new HttpError(400, 'SIGNATURE_NOT_FOUND', 'Signature introuvable ou archivée')
    signatureId = sig.id
  }
  let logoUrl: string | null = null
  if (body.logoUrl) {
    const clean = String(body.logoUrl).trim()
    if (clean && !resolveSealedLogo(clean)) throw new HttpError(400, 'LOGO_INVALID', 'Logo introuvable — uploadez-le d\u2019abord via /api/gestion/logos')
    logoUrl = clean || null
  }
  const headerHtml = body.headerHtml != null && String(body.headerHtml).trim() ? sanitizeTemplateHtml(String(body.headerHtml)) : null
  const footerHtml = body.footerHtml != null && String(body.footerHtml).trim() ? sanitizeTemplateHtml(String(body.footerHtml)) : null
  return { name, docType, layout, signatureId, logoUrl, headerHtml, footerHtml }
}

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const items = await db.documentTemplate.findMany({
      where: { status: { not: 'ARCHIVED' } },
      orderBy: [{ docType: 'asc' }, { updatedAt: 'desc' }],
    })
    const actives = await db.documentTemplate.findMany({ where: { status: 'ACTIVE' } })
    const active: Record<string, { id: string; name: string; version: number }> = {}
    for (const t of actives) active[t.docType] = { id: t.id, name: t.name, version: t.version }
    const archived = await db.documentTemplate.count({ where: { status: 'ARCHIVED' } })
    return NextResponse.json({ items, active, archivedCount: archived })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const body = (await req.json()) as Record<string, unknown>
    const fields = await validateTemplateFields(body)
    const wantActive = body.status === 'ACTIVE'
    const created = await db.$transaction(async (tx) => {
      if (wantActive) {
        await tx.documentTemplate.updateMany({ where: { docType: fields.docType, status: 'ACTIVE' }, data: { status: 'ARCHIVED' } })
      }
      return tx.documentTemplate.create({
        data: {
          name: fields.name,
          docType: fields.docType,
          status: wantActive ? 'ACTIVE' : 'DRAFT',
          version: 1,
          layout: JSON.stringify(fields.layout),
          headerHtml: fields.headerHtml,
          footerHtml: fields.footerHtml,
          signatureId: fields.signatureId,
          logoUrl: fields.logoUrl,
          createdBy: g.session.sub,
          updatedBy: g.session.sub,
        },
      })
    })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'TEMPLATE_CREATED', entity: 'DocumentTemplate', entityId: created.id,
      meta: { name: created.name, docType: created.docType, status: created.status },
    })
    return NextResponse.json({ template: created }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
