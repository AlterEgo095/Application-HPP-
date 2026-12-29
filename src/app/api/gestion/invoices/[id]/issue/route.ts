/**
 * ÉMISSION (CRITIQUE LÉGAL §7.1-7.2) : DRAFT → ISSUED.
 * Numéro FAC attribué en transaction, PDF figé, échec ⇒ rollback ⇒ aucun numéro consommé.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { issueInvoice } from '@/lib/hpp-invoice-service'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const invoice = await issueInvoice(id, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true, invoice })
  } catch (e) {
    return errorResponse(e)
  }
}
