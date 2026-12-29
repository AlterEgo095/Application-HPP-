/** Staff : thread client — GET messages + POST réponse + PATCH archive. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { getMessages, getThreadForAccess, markThreadRead, postMessage } from '@/lib/hpp-message-service'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ threadId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { threadId } = await ctx.params
    const thread = await getThreadForAccess(threadId)
    if (!thread) throw new HttpError(404, 'NOT_FOUND', 'Conversation introuvable')
    const afterId = req.nextUrl.searchParams.get('after') ?? undefined
    const messages = await getMessages(threadId, afterId)
    await markThreadRead(threadId, false, g.session.sub)
    return NextResponse.json({ thread, messages })
  } catch (e) {
    return errorResponse(e)
  }
}

const replySchema = z.object({ body: z.string().min(1).max(2000), attachmentIds: z.array(z.string()).max(5).optional() })

export async function POST(req: NextRequest, ctx: { params: Promise<{ threadId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { threadId } = await ctx.params
    const thread = await getThreadForAccess(threadId)
    if (!thread) throw new HttpError(404, 'NOT_FOUND', 'Conversation introuvable')
    const parsed = replySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Message invalide' }, { status: 400 })
    const message = await postMessage(threadId, { id: g.session.sub, role: g.session.role }, parsed.data.body, parsed.data.attachmentIds)
    return NextResponse.json({ ok: true, message }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ threadId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { threadId } = await ctx.params
    const parsed = z.object({ archived: z.boolean() }).safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
    const thread = await getThreadForAccess(threadId)
    if (!thread) throw new HttpError(404, 'NOT_FOUND', 'Conversation introuvable')
    await db.messageThread.update({ where: { id: threadId }, data: { archived: parsed.data.archived } })
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'UPDATE',
      entity: 'MessageThread', entityId: threadId, meta: { archived: parsed.data.archived },
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
