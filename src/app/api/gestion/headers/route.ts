/**
 * Phase 8A — Bibliothèque d'en-têtes / pieds réutilisables.
 * GET  : liste (staff).
 * POST : création (ADMIN) — HTML sanitizé DOMPurify avant stockage.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { sanitizeTemplateHtml } from '@/lib/hpp-document-templates'

export const dynamic = 'force-dynamic'

const NAME_RE = /^.{1,80}$/

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const items = await db.documentHeader.findMany({ orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] })
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const body = (await req.json()) as Record<string, unknown>
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!NAME_RE.test(name)) throw new HttpError(400, 'NAME_INVALID', 'Nom : 1 à 80 caractères')
    const headerHtmlRaw = String(body.headerHtml ?? '').trim()
    if (!headerHtmlRaw) throw new HttpError(400, 'HEADER_REQUIRED', 'HTML d\u2019en-tête requis')
    if (headerHtmlRaw.length > 4000) throw new HttpError(400, 'HEADER_TOO_LONG', 'En-tête : max 4000 caractères')
    const footerRaw = String(body.footerHtml ?? '').trim()
    if (footerRaw.length > 4000) throw new HttpError(400, 'FOOTER_TOO_LONG', 'Pied : max 4000 caractères')
    const isDefault = body.isDefault === true
    const headerHtml = sanitizeTemplateHtml(headerHtmlRaw)
    const footerHtml = footerRaw ? sanitizeTemplateHtml(footerRaw) : null
    if (!headerHtml.trim()) throw new HttpError(400, 'HEADER_EMPTY_AFTER_SANITIZE', 'En-tête vide après sanitization — balises non autorisées ?')

    const created = await db.$transaction(async (tx) => {
      if (isDefault) await tx.documentHeader.updateMany({ data: { isDefault: false } })
      return tx.documentHeader.create({
        data: { name, headerHtml, footerHtml, isDefault, createdBy: g.session.sub },
      })
    })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'HEADER_CREATED', entity: 'DocumentHeader', entityId: created.id,
      meta: { name, isDefault },
    })
    return NextResponse.json({ header: created }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
