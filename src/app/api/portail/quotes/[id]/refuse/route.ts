/** Portail : refus devis client (raison obligatoire) + audit PORTAL_QUOTE_REFUSED. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { refuseQuote } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

const schema = z.object({ reason: z.string().min(3).max(500) })

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'REASON_REQUIRED', message: 'Motif de refus requis (3-500 caractères)' }, { status: 400 })
    }
    const owned = await db.quote.findFirst({ where: { id, clientId: g.session.clientId }, select: { id: true } })
    if (!owned) throw new HttpError(404, 'NOT_FOUND', 'Devis introuvable')
    const quote = await refuseQuote(id, parsed.data.reason, g.session.session.sub, 'CLIENT', { byClient: true })
    return NextResponse.json({ ok: true, quote })
  } catch (e) {
    return errorResponse(e)
  }
}
