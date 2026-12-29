/** Annulation VOID (§7.3) — motif obligatoire (10-500), numéro conservé, PDF VOID séparé (D-P3-4). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { voidInvoice } from '@/lib/hpp-invoice-service'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = z.object({ reason: z.string().min(1).max(500) }).safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'REASON_REQUIRED', message: 'Motif d\u2019annulation obligatoire (10-500 caractères)' }, { status: 400 })
    }
    const invoice = await voidInvoice(id, parsed.data.reason, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true, invoice })
  } catch (e) {
    return errorResponse(e)
  }
}
