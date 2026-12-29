/** Portail : PDF devis figé (scope client + audit PORTAL_QUOTE_PDF_ACCESS). */
import { NextRequest, NextResponse } from 'next/server'
import path from 'path'
import { readFileSync } from 'fs'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { uploadsRoot } from '@/lib/hpp-storage'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const quote = await db.quote.findFirst({
      where: { id, clientId: g.session.clientId },
      select: { id: true, number: true, pdfPath: true, status: true },
    })
    if (!quote || quote.status === 'DRAFT') throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    if (!quote.pdfPath) throw new HttpError(404, 'NO_PDF_YET', 'PDF non disponible')
    const absPath = path.join(uploadsRoot(), quote.pdfPath.replace(/^uploads\//, ''))
    let bytes: Buffer
    try {
      bytes = readFileSync(absPath)
    } catch {
      throw new HttpError(404, 'NO_PDF_YET', 'Fichier PDF introuvable')
    }
    await writeAuditLog({
      actorId: g.session.session.sub, actorRole: 'CLIENT', action: 'PORTAL_QUOTE_PDF_ACCESS',
      entity: 'Quote', entityId: quote.id, meta: { number: quote.number },
    })
    return new NextResponse(bytes as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="devis-${quote.number}.pdf"`,
        'Cache-Control': 'private, max-age=3600',
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
