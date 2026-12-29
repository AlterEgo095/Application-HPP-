/** Envoi devis DRAFT → SENT (PDF figé à l'envoi). */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { sendQuote } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const quote = await sendQuote(id, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true, quote })
  } catch (e) {
    return errorResponse(e)
  }
}
