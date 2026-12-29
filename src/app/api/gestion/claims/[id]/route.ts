/** Staff : détail réclamation + thread + messages. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const claim = await db.claim.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true, email: true } },
        shipment: { select: { id: true, number: true, status: true, origin: true, destination: true } },
        threads: { select: { id: true } },
      },
    })
    if (!claim) throw new HttpError(404, 'NOT_FOUND', 'Réclamation introuvable')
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
