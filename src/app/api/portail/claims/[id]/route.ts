/** Portail : détail réclamation (ownership strict 403 + audit) + thread rattaché. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { errorResponse, HttpError } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const claim = await db.claim.findFirst({
      where: { id, clientId: g.session.clientId },
      include: {
        shipment: { select: { id: true, number: true, status: true, origin: true, destination: true } },
        threads: { select: { id: true } },
      },
    })
    if (!claim) {
      await writeAuditLog({
        actorId: g.session.session.sub,
        actorRole: 'CLIENT',
        action: 'SCOPE_VIOLATION',
        entity: 'Claim',
        entityId: id,
      })
      throw new HttpError(403, 'FORBIDDEN', 'Réclamation introuvable ou accès refusé')
    }
    const thread = claim.threads[0]
    const messages = thread
      ? await db.message.findMany({
          where: { threadId: thread.id },
          orderBy: { createdAt: 'asc' },
          select: { id: true, senderRole: true, body: true, createdAt: true },
        })
      : []
    return NextResponse.json({ claim: { ...claim, threads: undefined }, messages })
  } catch (e) {
    return errorResponse(e)
  }
}
