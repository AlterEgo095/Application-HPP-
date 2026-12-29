/** Staff : SSE temps réel d'un thread (RBAC staff). */
import { NextRequest } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { getMessages, getThreadForAccess } from '@/lib/hpp-message-service'
import { sseStream, sseResponse } from '@/lib/hpp-sse'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ threadId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { threadId } = await ctx.params
    const thread = await getThreadForAccess(threadId)
    if (!thread) throw new HttpError(404, 'NOT_FOUND', 'Conversation introuvable')

    let lastMessageId = req.nextUrl.searchParams.get('after') ?? ''
    if (!lastMessageId) {
      const all = await getMessages(threadId)
      lastMessageId = all.length ? all[all.length - 1].id : ''
    }

    const stream = sseStream({
      signal: req.signal,
      intervalMs: 2000,
      poll: async () => {
        const fresh = await getMessages(threadId, lastMessageId || undefined)
        if (fresh.length === 0) return null
        lastMessageId = fresh[fresh.length - 1].id
        return [
          {
            event: 'message',
            data: { messages: fresh.map((m) => ({ id: m.id, senderRole: m.senderRole, body: m.body, createdAt: m.createdAt })) },
          },
        ]
      },
    })
    return sseResponse(stream)
  } catch (e) {
    return errorResponse(e)
  }
}
