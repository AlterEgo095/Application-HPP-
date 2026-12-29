/** Portail : messages d'un thread (ownership strict) + réponse + marquage lu. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { getMessages, getThreadForAccess, markThreadRead, postMessage } from '@/lib/hpp-message-service'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ threadId: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { threadId } = await ctx.params
    const thread = await getThreadForAccess(threadId, g.session.clientId)
    if (!thread) throw new HttpError(403, 'FORBIDDEN', 'Conversation introuvable ou accès refusé')
    const afterId = req.nextUrl.searchParams.get('after') ?? undefined
    const messages = await getMessages(threadId, afterId)
    await markThreadRead(threadId, true, g.session.session.sub)
    return NextResponse.json({ thread: { id: thread.id, subject: thread.subject }, messages })
  } catch (e) {
    return errorResponse(e)
  }
}

const replySchema = z.object({ body: z.string().min(1).max(2000), attachmentIds: z.array(z.string()).max(5).optional() })

export async function POST(req: NextRequest, ctx: { params: Promise<{ threadId: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { threadId } = await ctx.params
    const thread = await getThreadForAccess(threadId, g.session.clientId)
    if (!thread) throw new HttpError(403, 'FORBIDDEN', 'Conversation introuvable ou accès refusé')
    const parsed = replySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Message invalide' }, { status: 400 })
    const message = await postMessage(threadId, { id: g.session.session.sub, role: 'CLIENT' }, parsed.data.body, parsed.data.attachmentIds)
    return NextResponse.json({ ok: true, message }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
