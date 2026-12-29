/** Staff : rejeter une réclamation (motif obligatoire). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { transitionClaim } from '@/lib/hpp-claim-service'

export const dynamic = 'force-dynamic'

const schema = z.object({ reason: z.string().min(5).max(2000) })

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Motif obligatoire (5-2000 caractères)' }, { status: 400 })
    const claim = await transitionClaim(id, 'REJECTED', { resolution: parsed.data.reason, actorId: g.session.sub, actorRole: g.session.role })
    return NextResponse.json({ ok: true, claim })
  } catch (e) {
    return errorResponse(e)
  }
}
