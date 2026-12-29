/** Portail : acceptation devis client (SENT non expiré uniquement) + audit PORTAL_QUOTE_ACCEPTED. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { acceptQuote } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    await req.json().catch(() => null) // body optionnel
    const owned = await db.quote.findFirst({ where: { id, clientId: g.session.clientId }, select: { id: true } })
    if (!owned) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    const quote = await acceptQuote(id, g.session.session.sub, 'CLIENT', { byClient: true })
    return NextResponse.json({ ok: true, quote })
  } catch (e) {
    return errorResponse(e)
  }
}
