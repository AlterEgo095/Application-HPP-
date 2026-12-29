/**
 * Phase 8A — Duplication d'un template (ADMIN) : copie en DRAFT v1, jamais ACTIVE
 * directement (l'activation passe par PATCH avec exclusivité 1 actif/docType).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const copy = await db.$transaction(async (tx) => {
      const src = await tx.documentTemplate.findUnique({ where: { id } })
      if (!src) throw new HttpError(404, 'NOT_FOUND', 'Template introuvable')
      return tx.documentTemplate.create({
        data: {
          name: `${src.name} (copie)`.slice(0, 80),
          docType: src.docType,
          status: 'DRAFT',
          version: 1,
          layout: src.layout,
          headerHtml: src.headerHtml,
          footerHtml: src.footerHtml,
          signatureId: src.signatureId,
          logoUrl: src.logoUrl,
          createdBy: g.session.sub,
          updatedBy: g.session.sub,
        },
      })
    })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'TEMPLATE_DUPLICATED', entity: 'DocumentTemplate', entityId: copy.id,
      meta: { sourceId: id, name: copy.name, docType: copy.docType },
    })
    return NextResponse.json({ template: copy }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
