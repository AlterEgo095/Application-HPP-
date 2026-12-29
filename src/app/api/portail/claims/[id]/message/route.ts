/** Portail : répondre dans le thread d'une réclamation (ownership strict). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { postMessage } from '@/lib/hpp-message-service'

export const dynamic = 'force-dynamic'

const schema = z.object({ body: z.string().min(1).max(2000) })

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Message invalide (1-2000 caractères)' }, { status: 400 })

    const claim = await db.claim.findFirst({
      where: { id, clientId: g.session.clientId },
      include: { threads: { select: { id: true } } },
    })
    if (!claim) throw new HttpError(403, 'FORBIDDEN', 'Réclamation introuvable ou accès refusé')
    const thread = claim.threads[0]
    if (!thread) throw new HttpError(404, 'NOT_FOUND', 'Thread introuvable')

    const message = await postMessage(thread.id, { id: g.session.session.sub, role: 'CLIENT' }, parsed.data.body)
    return NextResponse.json({ ok: true, message }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
