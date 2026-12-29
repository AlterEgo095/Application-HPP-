/**
 * Stream PDF facture FIGÉ (§7.2 — source de vérité légale, JAMAIS régénéré).
 * - DRAFT → 404 NO_PDF_YET (aucun PDF légal avant émission).
 * - `?version=void` → sert le PDF VOID avec bandeau ANNULÉE si présent (D-P3-4).
 * - pdfPath relatif type `invoices/2026/0001.pdf` → résolu sous invoicesRoot().
 */
import { NextRequest, NextResponse } from 'next/server'
import path from 'path'
import { readFileSync } from 'fs'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { invoicesRoot } from '@/lib/hpp-storage'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const wantVoid = req.nextUrl.searchParams.get('version') === 'void'
    const invoice = await db.invoice.findUnique({
      where: { id },
      select: { id: true, number: true, draftRef: true, status: true, pdfPath: true, voidPdfPath: true },
    })
    if (!invoice) throw new HttpError(404, 'NOT_FOUND', 'Facture introuvable')
    if (invoice.status === 'DRAFT') throw new HttpError(404, 'NO_PDF_YET', 'Aucun PDF légal — émettez la facture (ISSUED) d\u2019abord')
    const relPath = wantVoid ? invoice.voidPdfPath : invoice.pdfPath
    if (!relPath) throw new HttpError(404, 'NO_PDF_YET', wantVoid ? 'Aucun PDF VOID pour cette facture' : 'Aucun PDF figé pour cette facture')
    // pdfPath stocké AVEC le préfixe `invoices/` — résolu sous invoicesRoot()
    const absPath = path.join(invoicesRoot(), relPath.replace(/^invoices\//, ''))
    let bytes: Buffer
    try {
      bytes = readFileSync(absPath)
    } catch {
      throw new HttpError(404, 'NO_PDF_YET', 'Fichier PDF introuvable sur le stockage')
    }
    const base = invoice.number ?? invoice.draftRef ?? invoice.id
    const fileName = wantVoid ? `facture-${base}-void.pdf` : `facture-${base}.pdf`
    return new NextResponse(bytes as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${fileName}"`,
        'Cache-Control': 'private, max-age=3600',
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
