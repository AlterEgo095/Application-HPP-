/** Portail : réclamations du client (création + liste, scoped — Phase 5 service). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { createClaim, CLAIM_TYPES } from '@/lib/hpp-claim-service'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  const items = await db.claim.findMany({
    where: { clientId: g.session.clientId },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { shipment: { select: { number: true } } },
  })
  return NextResponse.json({ items })
}

const schema = z.object({
  subject: z.string().min(3).max(120),
  description: z.string().min(10).max(2000),
  type: z.enum(['DAMAGE', 'DELAY', 'LOST', 'WRONG_ITEM', 'BILLING', 'OTHER']).optional(),
  shipmentId: z.string().optional(),
  invoiceId: z.string().optional(),
})

export async function POST(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    const claim = await createClaim({
      clientId: g.session.clientId,
      subject: parsed.data.subject,
      description: parsed.data.description,
      type: parsed.data.type ?? 'OTHER',
      shipmentId: parsed.data.shipmentId,
      invoiceId: parsed.data.invoiceId,
      createdBy: g.session.session.sub,
      actorRole: 'CLIENT',
    })
    return NextResponse.json({ ok: true, claim }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
