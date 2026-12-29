/** Push (Phase 6.5, D18) — désabonnement : supprime LA subscription du user (ownership strict). */
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withAnySession } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

const schema = z.object({ endpoint: z.string().min(1) })

export async function POST(req: NextRequest) {
  const g = await withAnySession()
  if (!g.ok) return g.res
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
    const deleted = await db.pushSubscription.deleteMany({
      where: { endpoint: parsed.data.endpoint, userId: g.session.session.sub },
    })
    return NextResponse.json({ ok: true, deleted: deleted.count })
  } catch (e) {
    return errorResponse(e)
  }
}
