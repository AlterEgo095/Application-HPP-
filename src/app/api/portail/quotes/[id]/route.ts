/** Portail : détail devis du client — scope strict (404 si hors scope = pas d'existence leak). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const quote = await db.quote.findFirst({
      where: { id, clientId: g.session.clientId },
      include: {
        client: { select: { id: true, name: true } },
        lines: { orderBy: { position: 'asc' } },
      },
    })
    if (!quote) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    // Le client ne voit jamais ses brouillons internes
    if (quote.status === 'DRAFT') throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    const expired = quote.status === 'SENT' && quote.expiresAt ? quote.expiresAt.getTime() < Date.now() : false
    return NextResponse.json({
      quote: {
        id: quote.id, number: quote.number, status: quote.status, currency: quote.currency,
        exchangeRate: quote.exchangeRate, subtotal: quote.subtotal, discount: quote.discount,
        discountType: quote.discountType, taxRate: quote.taxRate, taxAmount: quote.taxAmount,
        total: quote.total, notesPublic: quote.notesPublic, expiresAt: quote.expiresAt,
        sentAt: quote.sentAt, acceptedAt: quote.acceptedAt, refusedAt: quote.refusedAt,
        refusedReason: quote.refusedReason, pdfPath: quote.pdfPath, expired,
        client: quote.client, lines: quote.lines,
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
