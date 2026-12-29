/**
 * Portail : PDF facture FIGÉ (scope client + audit PORTAL_INVOICE_PDF_ACCESS).
 * D-P3-4 : facture VOID → sert le PDF séparé avec bandeau ANNULÉE (voidPdfPath) ;
 * le PDF original est la preuve légale, jamais exposé à la place du VOID.
 */
import { NextRequest, NextResponse } from 'next/server'
import path from 'path'
import { readFileSync } from 'fs'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { invoicesRoot } from '@/lib/hpp-storage'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const invoice = await db.invoice.findFirst({
      where: { id, clientId: g.session.clientId, status: { in: ['ISSUED', 'VOID'] } },
      select: { id: true, number: true, status: true, pdfPath: true, voidPdfPath: true },
    })
    if (!invoice) throw new HttpError(404, 'NOT_FOUND', 'Facture introuvable')
    // VOID → client voit le PDF annulé (bandeau ANNULÉE), jamais l'original sans bandeau (interdit 41)
    const rel = invoice.status === 'VOID' && invoice.voidPdfPath ? invoice.voidPdfPath : invoice.pdfPath
    if (!rel) throw new HttpError(404, 'NO_PDF_YET', 'PDF non disponible')
    const absPath = path.join(invoicesRoot(), rel.replace(/^invoices\//, ''))
    let bytes: Buffer
    try {
      bytes = readFileSync(absPath)
    } catch {
      throw new HttpError(404, 'NO_PDF_YET', 'Fichier PDF introuvable')
    }
    await writeAuditLog({
      actorId: g.session.session.sub, actorRole: 'CLIENT', action: 'PORTAL_INVOICE_PDF_ACCESS',
      entity: 'Invoice', entityId: invoice.id,
      meta: { number: invoice.number, version: invoice.status === 'VOID' ? 'VOID' : 'ORIGINAL' },
    })
    const suffix = invoice.status === 'VOID' ? '-annulee' : ''
    return new NextResponse(bytes as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="facture-${invoice.number ?? 'brouillon'}${suffix}.pdf"`,
        'Cache-Control': 'private, max-age=3600',
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
