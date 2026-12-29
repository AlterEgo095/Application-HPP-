/**
 * Stream PDF devis FIGÉ (phase 3) — lecture seule du fichier figé à SENT.
 * - DRAFT (pdfPath null) → 404 NO_PDF_YET : le staff passe par un envoi d'abord.
 * - pdfPath stocké est relatif type `uploads/<clientId>/quote/x.pdf` → résolu sous uploadsRoot().
 * - AUCUNE régénération : le PDF est immuable après SENT (§3.16) — pas de route de regen.
 */
import { NextRequest, NextResponse } from 'next/server'
import path from 'path'
import { readFileSync } from 'fs'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { uploadsRoot } from '@/lib/hpp-storage'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const quote = await db.quote.findUnique({ where: { id }, select: { id: true, number: true, pdfPath: true } })
    if (!quote) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    if (!quote.pdfPath) throw new HttpError(404, 'NO_PDF_YET', 'Aucun PDF figé — envoyez le devis pour figer le PDF')
    const absPath = path.join(uploadsRoot(), quote.pdfPath.replace(/^uploads\//, ''))
    let bytes: Buffer
    try {
      bytes = readFileSync(absPath)
    } catch {
      throw new HttpError(404, 'NO_PDF_YET', 'Fichier PDF introuvable sur le stockage')
    }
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
