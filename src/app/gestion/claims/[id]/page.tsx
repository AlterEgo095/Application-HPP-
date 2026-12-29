'use client'

/** /gestion/claims/[id] — détail + résolution/rejet + conversation temps réel (Phase 5). */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { StatusPill } from '@/components/hpp/status-pill'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BottomSheet } from '@/components/hpp/bottom-sheet'

interface ClaimDetail {
  id: string
  reference: string
  subject: string
  description: string
  type: string
  status: string
  resolution: string | null
  createdAt: string
  client: { id: string; name: string; email: string }
  shipment: { id: string; number: string } | null
}

interface Msg {
  id: string
  senderRole: string
  body: string
  createdAt: string
}

export default function GestionClaimDetail() {
  const { id } = useParams<{ id: string }>()
  const [claim, setClaim] = useState<ClaimDetail | null>(null)
  const [messages, setMessages] = useState<Msg[]>([])
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<'resolve' | 'reject' | null>(null)
  const [resolution, setResolution] = useState('')

  const load = useCallback(() => {
    return api<{ claim: ClaimDetail; messages: Msg[] }>(`/api/gestion/claims/${id}`)
      .then((d) => {
        setClaim(d.claim)
        setMessages(d.messages)
      })
      .catch((e) => toast.error(apiErrorMessage((e as Error).message)))
  }, [id])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  async function send() {
    if (!reply.trim()) return
    setBusy(true)
    try {
      const d = await api<{ message: Msg }>(`/api/gestion/claims/${id}/message`, {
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

  async function submitDecision(kind: 'resolve' | 'reject') {
    setBusy(true)
    try {
      const url = kind === 'resolve' ? 'resolve' : 'reject'
      const body = kind === 'resolve' ? { resolution: resolution.trim() } : { reason: resolution.trim() }
      await api(`/api/gestion/claims/${id}/${url}`, { method: 'POST', body: JSON.stringify(body) })
      toast.success(kind === 'resolve' ? 'Réclamation résolue' : 'Réclamation rejetée')
      setSheet(null)
      setResolution('')
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  if (!claim) return <p className="text-sm text-slate-500">Chargement…</p>

  const canDecide = claim.status === 'OPEN' || claim.status === 'IN_REVIEW'

  return (
    <div className="space-y-4" data-hpp-claim-ref={claim.reference}>
      <AppHeader title={claim.reference} backHref="/gestion/claims" />

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <StatusPill status={claim.status} />
          {canDecide && (
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setSheet('reject')} className="rounded-xl border-red-200 text-red-700">
                Rejeter
              </Button>
              <Button type="button" size="sm" onClick={() => setSheet('resolve')} className="rounded-xl bg-[#30A46C] text-white">
                Résoudre
              </Button>
            </div>
          )}
        </div>
        <h2 className="mt-2 font-semibold text-slate-900">{claim.subject}</h2>
        <p className="mt-1 text-sm text-slate-600">{claim.description}</p>
        <p className="mt-1 text-xs text-slate-500">
          {claim.client.name} · {claim.client.email}
          {claim.shipment && (
            <>
              {' '}
              · <Link href={`/gestion/shipments/${claim.shipment.id}`} className="font-mono text-[#0B5FFF]">{claim.shipment.number}</Link>
            </>
          )}
        </p>
        {claim.resolution && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{claim.resolution}</p>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="Conversation">
        <h2 className="mb-3 font-semibold text-slate-900">Conversation</h2>
        <ol className="space-y-3">
          {messages.map((m) => (
            <li key={m.id} className={`flex ${m.senderRole === 'STAFF' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-3 py-2 ${
                  m.senderRole === 'STAFF' ? 'bg-[#0B5FFF] text-white' : 'bg-slate-100 text-slate-800'
                }`}
                data-hpp-msg-role={m.senderRole}
              >
                <p className="text-sm">{m.body}</p>
                <p className={`mt-0.5 text-[10px] ${m.senderRole === 'STAFF' ? 'text-white/70' : 'text-slate-500'}`}>
                  {m.senderRole === 'CLIENT' ? 'Client' : 'HPP'} · {fmtDateTime(m.createdAt)}
                </p>
              </div>
            </li>
          ))}
          {messages.length === 0 && <li className="text-sm text-slate-500">Aucun message.</li>}
        </ol>
        <div className="mt-4 flex gap-2">
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="Répondre au client…"
            aria-label="Répondre au client"
            className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <Button type="button" onClick={send} disabled={busy || !reply.trim()} className="rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]">
            Envoyer
          </Button>
        </div>
      </section>

      <BottomSheet open={sheet !== null} onOpenChange={(v) => !v && setSheet(null)} title={sheet === 'resolve' ? 'Résoudre' : 'Rejeter'}>
        <div className="space-y-3 pb-4">
          <div className="space-y-1.5">
            <Label htmlFor="resolution">{sheet === 'resolve' ? 'Résolution (obligatoire)' : 'Motif du rejet (obligatoire)'}</Label>
            <Input id="resolution" value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Ex : remboursement émis le …" maxLength={2000} />
          </div>
          <Button
            type="button"
            onClick={() => sheet && submitDecision(sheet)}
            disabled={busy || resolution.trim().length < 5}
            className={`w-full rounded-xl text-white ${sheet === 'resolve' ? 'bg-[#30A46C]' : 'bg-red-600'}`}
          >
            {busy ? 'Enregistrement…' : 'Confirmer'}
          </Button>
        </div>
      </BottomSheet>
    </div>
  )
}
