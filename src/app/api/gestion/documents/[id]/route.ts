/** Staff : document — GET détail, PATCH (docType/isInternal/title), DELETE soft (archivedAt). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { archiveDocument } from '@/lib/hpp-document-service'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({
  docType: z.string().max(30).optional(),
  isInternal: z.boolean().optional(),
  title: z.string().max(120).optional(),
})

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const doc = await db.document.findFirst({
      where: { id },
      include: { client: { select: { id: true, name: true } }, shipment: { select: { id: true, number: true } } },
    })
    if (!doc) throw new HttpError(404, 'NOT_FOUND', 'Document introuvable')
    return NextResponse.json({ document: doc })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const existing = await db.document.findFirst({ where: { id, archivedAt: null }, select: { id: true } })
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Document introuvable (ou archivé)')
    const doc = await db.document.update({ where: { id }, data: parsed.data })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'UPDATE',
      entity: 'Document', entityId: id, meta: { fields: Object.keys(parsed.data) },
    })
    return NextResponse.json({ ok: true, document: doc })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const existing = await db.document.findFirst({ where: { id, archivedAt: null }, select: { id: true } })
    if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Document introuvable (ou déjà archivé)')
    await archiveDocument(id, g.session.sub)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
