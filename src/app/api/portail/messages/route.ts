/** Portail : conversations — GET threads + POST créer thread avec 1er message. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { listThreadsForClient, postMessage } from '@/lib/hpp-message-service'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  const items = await listThreadsForClient(g.session.clientId)
  return NextResponse.json({ items })
}

const createSchema = z.object({
  subject: z.string().min(3).max(120),
  body: z.string().min(1).max(2000),
  claimId: z.string().optional(),
})

export async function POST(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Champs invalides' }, { status: 400 })
    if (parsed.data.claimId) {
      const owned = await db.claim.findFirst({ where: { id: parsed.data.claimId, clientId: g.session.clientId }, select: { id: true } })
      if (!owned) return NextResponse.json({ error: 'Réclamation introuvable ou accès refusé' }, { status: 403 })
    }
    const thread = await db.messageThread.create({
      data: {
        clientId: g.session.clientId,
        subject: parsed.data.subject,
        claimId: parsed.data.claimId,
        createdBy: g.session.session.sub,
      },
    })
    await postMessage(thread.id, { id: g.session.session.sub, role: 'CLIENT' }, parsed.data.body)
    await writeAuditLog({
      actorId: g.session.session.sub, actorRole: 'CLIENT', action: 'CREATE',
      entity: 'MessageThread', entityId: thread.id, meta: { subject: parsed.data.subject },
    })
    return NextResponse.json({ ok: true, thread }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
