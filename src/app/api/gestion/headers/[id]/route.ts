/**
 * Phase 8A — En-tête réutilisable par id.
 * PATCH  : renommage / HTML / défaut (ADMIN) — HTML re-sanitizé.
 * DELETE : suppression (ADMIN) — les templates ont COPIÉ le HTML à l'enregistrement,
 *          les documents déjà générés ne sont JAMAIS impactés.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { sanitizeTemplateHtml } from '@/lib/hpp-document-templates'

export const dynamic = 'force-dynamic'

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const body = (await req.json()) as Record<string, unknown>
    const existing = await db.documentHeader.findUnique({ where: { id } })
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'En-tête introuvable')
    const patch: Record<string, unknown> = {}
    if (body.name !== undefined) {
      const name = String(body.name).trim()
      if (!name || name.length > 80) throw new HttpError(400, 'NAME_INVALID', 'Nom : 1 à 80 caractères')
      patch.name = name
    }
    if (body.headerHtml !== undefined) {
      const html = sanitizeTemplateHtml(String(body.headerHtml).trim())
      if (!html.trim()) throw new HttpError(400, 'HEADER_EMPTY_AFTER_SANITIZE', 'En-tête vide après sanitization')
      patch.headerHtml = html
    }
    if (body.footerHtml !== undefined) {
      const raw = String(body.footerHtml).trim()
      patch.footerHtml = raw ? sanitizeTemplateHtml(raw) : null
    }
    if (body.isDefault !== undefined) {
      patch.isDefault = body.isDefault === true
    }
    const updated = await db.$transaction(async (tx) => {
      if (patch.isDefault === true) await tx.documentHeader.updateMany({ data: { isDefault: false } })
      return tx.documentHeader.update({ where: { id }, data: patch })
    })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'HEADER_UPDATED', entity: 'DocumentHeader', entityId: id,
      meta: { name: updated.name, isDefault: updated.isDefault },
    })
    return NextResponse.json({ header: updated })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const existing = await db.documentHeader.findUnique({ where: { id } })
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'En-tête introuvable')
    await db.documentHeader.delete({ where: { id } })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'HEADER_DELETED', entity: 'DocumentHeader', entityId: id,
      meta: { name: existing.name },
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
