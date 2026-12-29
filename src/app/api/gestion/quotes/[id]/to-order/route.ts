/** Conversion devis ACCEPTED → commande CMD (tous staff, interdit 42 géré par le service). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { convertQuoteToOrder } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({
  lines: z
    .array(
      z.object({
        description: z.string().min(1).max(500),
        quantity: z.number().positive(),
        unitPrice: z.number().min(0),
      }),
    )
    .min(1)
    .optional(),
})

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = bodySchema.safeParse(await req.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const order = await convertQuoteToOrder(id, g.session.sub, g.session.role, parsed.data.lines ? { lines: parsed.data.lines } : undefined)
    return NextResponse.json({ ok: true, order }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
