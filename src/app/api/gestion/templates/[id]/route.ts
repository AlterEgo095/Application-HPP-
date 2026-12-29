/**
 * Phase 8A — Template par id.
 * GET    : détail (staff).
 * PATCH  : modification / activation (ADMIN) — activation exclusive : l'ancien ACTIF
 *          du même docType est ARCHIVÉ dans la même transaction (1 actif max).
 * DELETE : ARCHIVAGE soft (ADMIN) — jamais de hard delete (traçabilité).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import {
  parseTemplateLayout,
  sanitizeTemplateHtml,
  resolveSealedLogo,
} from '@/lib/hpp-document-templates'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const template = await db.documentTemplate.findUnique({ where: { id } })
    if (!template) throw new HttpError(404, 'NOT_FOUND', 'Template introuvable')
    return NextResponse.json({ template })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const body = (await req.json()) as Record<string, unknown>
    const updated = await db.$transaction(async (tx) => {
      const current = await tx.documentTemplate.findUnique({ where: { id } })
      if (!current) throw new HttpError(404, 'NOT_FOUND', 'Template introuvable')

      const patch: Record<string, unknown> = { updatedBy: g.session.sub }
      let contentChanged = false

      if (body.name !== undefined) {
        const name = String(body.name).trim()
        if (!name || name.length > 80) throw new HttpError(400, 'NAME_INVALID', 'Nom : 1 à 80 caractères')
        patch.name = name
        contentChanged = true
      }
      if (body.layout !== undefined) {
        patch.layout = JSON.stringify(parseTemplateLayout(typeof body.layout === 'string' ? body.layout : JSON.stringify(body.layout ?? {})))
        contentChanged = true
      }
      if (body.headerHtml !== undefined) {
        const html = String(body.headerHtml).trim()
        patch.headerHtml = html ? sanitizeTemplateHtml(html) : null
        contentChanged = true
      }
      if (body.footerHtml !== undefined) {
        const html = String(body.footerHtml).trim()
        patch.footerHtml = html ? sanitizeTemplateHtml(html) : null
        contentChanged = true
      }
      if (body.signatureId !== undefined) {
        if (body.signatureId) {
          const sig = await tx.documentSignature.findFirst({ where: { id: String(body.signatureId), isActive: true } })
          if (!sig) throw new HttpError(400, 'SIGNATURE_NOT_FOUND', 'Signature introuvable ou archivée')
          patch.signatureId = sig.id
        } else patch.signatureId = null
        contentChanged = true
      }
      if (body.logoUrl !== undefined) {
        const clean = String(body.logoUrl).trim()
        if (clean && !resolveSealedLogo(clean)) throw new HttpError(400, 'LOGO_INVALID', 'Logo introuvable — uploadez-le d\u2019abord via /api/gestion/logos')
        patch.logoUrl = clean || null
        contentChanged = true
      }

      let activated = false
      let nextStatus: string | undefined
      if (body.status !== undefined) {
        const s = String(body.status)
        if (!['DRAFT', 'ACTIVE', 'ARCHIVED'].includes(s)) throw new HttpError(400, 'STATUS_INVALID', 'status : DRAFT | ACTIVE | ARCHIVED')
        nextStatus = s
        patch.status = s
        if (s === 'ACTIVE') {
          // Exclusivité : archive tout autre template ACTIF du même docType
          await tx.documentTemplate.updateMany({
            where: { docType: current.docType, status: 'ACTIVE', id: { not: current.id } },
            data: { status: 'ARCHIVED' },
          })
          activated = current.status !== 'ACTIVE'
        }
      }
      // Version : incrémentée à chaque modification de contenu publiée (ou publication)
      if (contentChanged && (current.status === 'ACTIVE' || nextStatus === 'ACTIVE')) {
        patch.version = current.version + 1
      }
      const t = await tx.documentTemplate.update({ where: { id }, data: patch })
      return { t, activated }
    })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role,
      action: updated.activated ? 'TEMPLATE_ACTIVATED' : 'TEMPLATE_UPDATED',
      entity: 'DocumentTemplate', entityId: id,
      meta: { name: updated.t.name, docType: updated.t.docType, status: updated.t.status, version: updated.t.version },
    })
    return NextResponse.json({ template: updated.t })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const archived = await db.$transaction(async (tx) => {
      const current = await tx.documentTemplate.findUnique({ where: { id } })
      if (!current) throw new HttpError(404, 'NOT_FOUND', 'Template introuvable')
      return tx.documentTemplate.update({ where: { id }, data: { status: 'ARCHIVED', updatedBy: g.session.sub } })
    })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'TEMPLATE_ARCHIVED', entity: 'DocumentTemplate', entityId: id,
      meta: { name: archived.name, docType: archived.docType },
    })
    return NextResponse.json({ ok: true, template: archived })
  } catch (e) {
    return errorResponse(e)
  }
}
