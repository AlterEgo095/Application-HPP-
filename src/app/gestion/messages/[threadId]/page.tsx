'use client'

/** /gestion/messages/[threadId] — réponse au client (SSE temps réel + archive). */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { MessageBubble } from '@/components/ui/MessageBubble'
import { SkeletonList } from '@/components/hpp/empty-state'

interface Msg {
  id: string
  senderRole: string
  body: string
  createdAt: string
  attachments?: { id: string; title: string | null; mimeType: string; sizeBytes: number }[]
}

interface ThreadInfo {
  id: string
  subject: string | null
  archived: boolean
  client: { name: string }
}

export default function GestionThreadChat() {
  const { threadId } = useParams<{ threadId: string }>()
  const [thread, setThread] = useState<ThreadInfo | null>(null)
  const [messages, setMessages] = useState<Msg[] | null>(null)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    return api<{ thread: ThreadInfo; messages: Msg[] }>(`/api/gestion/messages/${threadId}`)
      .then((d) => {
        setThread(d.thread)
        setMessages(d.messages)
      })
      .catch((e) => toast.error(apiErrorMessage((e as Error).message)))
  }, [threadId])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  // SSE staff — reconnexion auto via EventSource natif (cookies GESTION)
  useEffect(() => {
    const es = new EventSource(`/api/gestion/messages/${threadId}/stream`)
    es.addEventListener('message', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { messages: Msg[] }
        if (data.messages?.length) {
          setMessages((prev) => {
            const known = new Set((prev ?? []).map((m) => m.id))
            const add = data.messages.filter((m) => !known.has(m.id))
            return add.length ? [...(prev ?? []), ...add] : prev
          })
        }
      } catch {
        /* ignore */
      }
    })
    es.addEventListener('error', () => es.close())
    return () => es.close()
  }, [threadId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function send() {
    if (!reply.trim()) return
    setBusy(true)
    try {
      const d = await api<{ message: Msg }>(`/api/gestion/messages/${threadId}`, {
        method: 'POST',
        body: JSON.stringify({ body: reply.trim() }),
      })
      setMessages((prev) => [...(prev ?? []), d.message])
      setReply('')
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function toggleArchive() {
    try {
      await api(`/api/gestion/messages/${threadId}`, { method: 'PATCH', body: JSON.stringify({ archived: !thread?.archived }) })
      toast.success(thread?.archived ? 'Conversation restaurée' : 'Conversation archivée')
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    }
  }

  if (messages === null) return <SkeletonList rows={3} />

  return (
    <div className="flex flex-col" style={{ minHeight: 'calc(100vh - 8rem)' }}>
      <AppHeader title={thread?.subject ?? thread?.client.name ?? 'Conversation'} backHref="/gestion/messages" />
      <div className="flex items-center justify-between py-2">
        <span className="text-xs text-slate-500">{thread?.client.name}</span>
        <button type="button" onClick={toggleArchive} className="text-xs font-semibold text-slate-600 hover:underline">
          {thread?.archived ? 'Restaurer' : 'Archiver'}
        </button>
      </div>

      <div className="flex-1 space-y-3 py-2" aria-label="Messages">
        {(messages ?? []).map((m) => (
          <MessageBubble
            key={m.id}
            body={m.body}
            senderRole={m.senderRole}
            createdAt={m.createdAt}
            attachments={m.attachments}
            own={m.senderRole === 'STAFF'}
            downloadBase="/api/gestion/messages/attachments"
            label={m.senderRole === 'CLIENT' ? 'Client' : 'HPP'}
          />
        ))}
        {messages.length === 0 && <p className="text-sm text-slate-500">Aucun message.</p>}
        <div ref={bottomRef} />
      </div>

      <div className="sticky bottom-24 flex gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <textarea
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          rows={2}
          maxLength={2000}
          placeholder="Répondre au client…"
          aria-label="Répondre au client"
          className="flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm"
        />
        <Button type="button" onClick={send} disabled={busy || !reply.trim()} className="rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]">
          {busy ? '…' : 'Envoyer'}
        </Button>
      </div>
    </div>
  )
}
