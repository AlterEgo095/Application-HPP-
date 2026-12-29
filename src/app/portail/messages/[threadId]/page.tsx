'use client'

/**
 * /portail/messages/[threadId] — chat temps réel SSE (Phase 5) enrichi Phase 6.5 :
 * pièces jointes (upload + previews + bubbles, Gap 3), cache offline D19,
 * envoi optimiste en avion (mutation en file d'attente, sans PJ).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { useRealtimeStream } from '@/hooks/use-realtime-stream'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { cachedFetch, enqueueMutation } from '@/lib/hpp-offline'
import { MessageBubble, type MessageAttachmentView } from '@/components/ui/MessageBubble'
import { MessageComposer, type PendingAttachment } from '@/components/ui/MessageComposer'
import { SkeletonList } from '@/components/hpp/empty-state'

interface Msg {
  id: string
  senderRole: string
  body: string
  createdAt: string
  attachments?: MessageAttachmentView[]
}

interface PendingMsg {
  localId: string
  body: string
  createdAt: string
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && !navigator.onLine
}

export default function ThreadChatPage() {
  const { threadId } = useParams<{ threadId: string }>()
  const [subject, setSubject] = useState<string | null>(null)
  const [messages, setMessages] = useState<Msg[] | null>(null)
  const [pendingMsgs, setPendingMsgs] = useState<PendingMsg[]>([])
  const [reply, setReply] = useState('')
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])
  const [busy, setBusy] = useState(false)
  const [denied, setDenied] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    return cachedFetch<{ thread: { subject: string | null }; messages: Msg[] }>(`/api/portail/messages/${threadId}`, undefined, {
      cacheKey: `portail-messages-thread-${threadId}`,
    })
      .then((d) => {
        setSubject(d.data.thread.subject)
        setMessages(d.data.messages)
        // réconciliation des messages optimistes devenus serveur
        setPendingMsgs((prev) =>
          prev.filter((p) => !d.data.messages.some((m) => m.senderRole === 'CLIENT' && m.body === p.body)),
        )
      })
      .catch(() => setDenied(true))
  }, [threadId])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  // Fin de sync offline → recharge (le message optimiste devient serveur)
  useEffect(() => {
    const onSynced = () => void load()
    window.addEventListener('hpp-offline-synced', onSynced)
    return () => window.removeEventListener('hpp-offline-synced', onSynced)
  }, [load])

  const onLiveMessages = useCallback((incoming: unknown[]) => {
    setMessages((prev) => {
      const known = new Set((prev ?? []).map((m) => m.id))
      const add = (incoming as Msg[]).filter((m) => !known.has(m.id))
      return add.length ? [...(prev ?? []), ...add] : prev
    })
  }, [])

  const { connected } = useRealtimeStream(threadId, onLiveMessages)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, pendingMsgs])

  async function send() {
    const body = reply.trim()
    if (!body && attachments.length === 0) return
    setBusy(true)

    // Hors ligne (sans PJ) → mutation en file d'attente + rendu optimiste ⏳
    if (isOffline() && attachments.length === 0) {
      setPendingMsgs((prev) => [...prev, { localId: `local-${Date.now()}`, body, createdAt: new Date().toISOString() }])
      setReply('')
      setBusy(false)
      await enqueueMutation('message-reply', `/api/portail/messages/${threadId}`, { body })
      return
    }

    try {
      const payload = { body: body || '📎', ...(attachments.length ? { attachmentIds: attachments.map((a) => a.docId) } : {}) }
      const d = await api<{ message: Msg }>(`/api/portail/messages/${threadId}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setMessages((prev) => [...(prev ?? []), d.message])
      setReply('')
      setAttachments([])
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  if (denied) return <p className="rounded-xl bg-red-50 p-4 text-sm text-red-700">Conversation introuvable ou accès refusé.</p>
  if (messages === null) return <SkeletonList rows={3} />

  return (
    <div className="flex flex-col" style={{ minHeight: 'calc(100vh - 8rem)' }}>
      <header className="sticky top-0 z-20 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h1 className="truncate font-semibold text-slate-900">{subject ?? 'Conversation'}</h1>
          <span className={`text-xs ${connected ? 'text-green-600' : 'text-slate-400'}`}>
            {connected ? '● temps réel' : '○ reconnexion…'}
          </span>
        </div>
      </header>

      <div className="flex-1 space-y-3 py-4" aria-label="Messages">
        {messages.map((m) => (
          <MessageBubble key={m.id} body={m.body} senderRole={m.senderRole} createdAt={m.createdAt} attachments={m.attachments} />
        ))}
        {pendingMsgs.map((p) => (
          <MessageBubble key={p.localId} body={p.body} senderRole="CLIENT" createdAt={p.createdAt} pending />
        ))}
        {messages.length === 0 && pendingMsgs.length === 0 && (
          <p className="text-sm text-slate-500">Envoyez le premier message — l&apos;équipe HPP répond ici.</p>
        )}
        <div ref={bottomRef} />
      </div>

      <MessageComposer
        value={reply}
        onChange={setReply}
        onSend={send}
        busy={busy}
        attachments={attachments}
        onAttachmentsChange={setAttachments}
        offline={isOffline()}
      />
    </div>
  )
}
