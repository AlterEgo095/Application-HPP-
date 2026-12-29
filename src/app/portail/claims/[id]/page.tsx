'use client'

/** /portail/claims/[id] — détail réclamation + conversation temps réel (SSE). */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight } from 'lucide-react'
import { StatusPill } from '@/components/hpp/status-pill'
import { useRealtimeStream } from '@/hooks/use-realtime-stream'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { SkeletonList } from '@/components/hpp/empty-state'

interface ClaimDetail {
  id: string
  reference: string
  subject: string
  description: string
  type: string
  status: string
  resolution: string | null
  createdAt: string
  shipment: { id: string; number: string; origin: string; destination: string } | null
}

interface Msg {
  id: string
  senderRole: string
  body: string
  createdAt: string
}

const TYPE_LABELS: Record<string, string> = {
  DAMAGE: 'Dommage',
  DELAY: 'Retard',
  LOST: 'Perte',
  WRONG_ITEM: 'Mauvais article',
  BILLING: 'Facturation',
  OTHER: 'Autre',
}

export default function ClaimDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [claim, setClaim] = useState<ClaimDetail | null>(null)
  const [denied, setDenied] = useState(false)
  const [messages, setMessages] = useState<Msg[]>([])
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    return api<{ claim: ClaimDetail; messages: Msg[] }>(`/api/portail/claims/${id}`)
      .then((d) => {
        setClaim(d.claim)
        setMessages(d.messages)
      })
      .catch(() => setDenied(true))
  }, [id])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  const onLiveMessages = useCallback((incoming: unknown[]) => {
    setMessages((prev) => {
      const known = new Set(prev.map((m) => m.id))
      const add = (incoming as Msg[]).filter((m) => !known.has(m.id))
      return add.length ? [...prev, ...add] : prev
    })
  }, [])

  const { connected } = useRealtimeStream(id, onLiveMessages)

  async function send() {
    if (!reply.trim()) return
    setBusy(true)
    try {
      const d = await api<{ message: Msg }>(`/api/portail/claims/${id}/message`, {
        method: 'POST',
        body: JSON.stringify({ body: reply.trim() }),
      })
      setMessages((prev) => [...prev, d.message])
      setReply('')
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  if (denied) return <p className="rounded-xl bg-red-50 p-4 text-sm text-red-700">Réclamation introuvable ou accès refusé.</p>
  if (!claim) return <SkeletonList rows={3} />

  return (
    <div className="space-y-4" data-hpp-claim-ref={claim.reference}>
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="font-mono text-sm font-semibold">{claim.reference}</span>
          <StatusPill status={claim.status} />
        </div>
        <h2 className="mt-2 font-semibold text-slate-900">{claim.subject}</h2>
        <p className="mt-1 text-sm text-slate-600">{claim.description}</p>
        <p className="mt-1 text-xs text-slate-500">
          {TYPE_LABELS[claim.type] ?? claim.type} · ouverte le {fmtDateTime(claim.createdAt)}
        </p>
        {claim.shipment && (
          <Link href={`/portail/shipments/${claim.shipment.id}`} className="mt-2 inline-flex items-center gap-1 text-sm text-[#0B5FFF]">
            Colis {claim.shipment.number} <ArrowRight className="h-3 w-3" aria-hidden /> {claim.shipment.destination}
          </Link>
        )}
        {claim.resolution && (
          <p className="mt-3 rounded-xl bg-green-50 p-3 text-sm text-green-800">Résolution : {claim.resolution}</p>
        )}
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="Conversation">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Conversation</h2>
          <span className={`text-xs ${connected ? 'text-green-600' : 'text-slate-400'}`}>
            {connected ? '● temps réel' : '○ reconnexion…'}
          </span>
        </div>
        <ol className="space-y-3">
          {messages.map((m) => (
            <li key={m.id} className={`flex ${m.senderRole === 'CLIENT' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-3 py-2 ${
                  m.senderRole === 'CLIENT' ? 'bg-[#0B5FFF] text-white' : 'bg-slate-100 text-slate-800'
                }`}
                data-hpp-msg-role={m.senderRole}
              >
                <p className="text-sm">{m.body}</p>
                <p className={`mt-0.5 text-[10px] ${m.senderRole === 'CLIENT' ? 'text-white/70' : 'text-slate-500'}`}>
                  {m.senderRole === 'CLIENT' ? 'Vous' : 'HPP'} · {fmtDateTime(m.createdAt)}
                </p>
              </div>
            </li>
          ))}
          {messages.length === 0 && <li className="text-sm text-slate-500">Aucun message pour le moment.</li>}
        </ol>

        {claim.status !== 'RESOLVED' && claim.status !== 'REJECTED' && (
          <div className="mt-4 flex gap-2">
            <textarea
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder="Votre réponse…"
              aria-label="Votre réponse"
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
            <Button type="button" onClick={send} disabled={busy || !reply.trim()} className="rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]">
              Envoyer
            </Button>
          </div>
        )}
      </section>
    </div>
  )
}
