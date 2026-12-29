/** Duplication devis → nouveau DRAFT (même lignes, nouveau numéro DEV). */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { duplicateQuote } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const quote = await duplicateQuote(id, g.session.sub)
    return NextResponse.json({ ok: true, quote }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
