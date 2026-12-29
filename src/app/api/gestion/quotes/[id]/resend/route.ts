/** Relance devis SENT|EXPIRED → SENT (prolonge la validité, PDF figé conservé). */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { resendQuote } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const quote = await resendQuote(id, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true, quote })
  } catch (e) {
    return errorResponse(e)
  }
}
