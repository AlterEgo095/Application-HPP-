'use client'

/** /gestion/quotes/[id] — détail devis : actions contextuelles par statut + PDF figé. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { Copy, FileText, MoreVertical, Send } from 'lucide-react'
import { toast } from 'sonner'
import { ActiveTemplateBanner } from '@/components/hpp/commerce/active-template-banner'
import { AppHeader } from '@/components/hpp/app-header'
import { TotalSummary } from '@/components/hpp/commerce/total-summary'
import { QuoteStatusPill } from '@/components/hpp/commerce/quote-status-pill'
import { PdfViewer } from '@/components/hpp/commerce/pdf-viewer'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { round2 } from '@/lib/hpp-money'
import { Button } from '@/components/ui/button'

interface QuoteDetail {
  id: string
  number: string
  status: string
  currency: string
  exchangeRate: number | null
  subtotal: number
  discount: number
  discountType: string | null
  taxRate: number
  taxAmount: number
  total: number
  notesInternal: string | null
  notesPublic: string | null
  validityDays: number
  sentAt: string | null
  acceptedAt: string | null
  refusedAt: string | null
  refusedReason: string | null
  cancelledAt: string | null
  cancelReason: string | null
  expiresAt: string | null
  pdfPath: string | null
  client: { id: string; name: string; email?: string | null; phone?: string | null }
  lines: { id: string; description: string; quantity: number; unitPrice: number; total: number }[]
}

async function post(url: string): Promise<never | void> {
  await api(url, { method: 'POST' })
}

export default function QuoteDetailPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [quote, setQuote] = useState<QuoteDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [pdfOpen, setPdfOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reasonSheet, setReasonSheet] = useState<'refuse' | 'cancel' | null>(null)
  const [reason, setReason] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ quote: QuoteDetail }>(`/api/gestion/quotes/${id}`)
      setQuote(r.quote)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  async function doAction(action: 'send' | 'accept' | 'resend' | 'duplicate' | 'to-order' | 'delete') {
    setBusy(true)
    try {
      if (action === 'delete') {
        if (!window.confirm('Supprimer définitivement ce brouillon ?')) {
          setBusy(false)
          return
        }
        await api(`/api/gestion/quotes/${id}`, { method: 'DELETE' })
        toast.success('Brouillon supprimé')
        router.push('/gestion/quotes')
        return
      }
      if (action === 'duplicate') {
        const r = await api<{ quote: { id: string; number: string } }>(`/api/gestion/quotes/${id}/duplicate`, { method: 'POST' })
        toast.success(`Dupliqué en ${r.quote.number}`)
        router.push(`/gestion/quotes/${r.quote.id}`)
        return
      }
      if (action === 'to-order') {
        const r = await api<{ order: { id: string; number: string } }>(`/api/gestion/quotes/${id}/to-order`, { method: 'POST' })
        toast.success(`Commande ${r.order.number} créée`)
        router.push(`/gestion/orders/${r.order.id}`)
        return
      }
      await post(`/api/gestion/quotes/${id}/${action}`)
      toast.success({
        send: 'Devis envoyé — PDF figé',
        accept: 'Devis marqué accepté',
        resend: 'Devis relancé — validité prolongée',
      }[action])
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function submitReason() {
    if (!reasonSheet || reason.trim().length < 3) {
      toast.error('Motif requis (3 caractères minimum)')
      return
    }
    setBusy(true)
    try {
      await api(`/api/gestion/quotes/${id}/${reasonSheet}`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) })
      toast.success(reasonSheet === 'refuse' ? 'Devis marqué refusé' : 'Devis annulé')
      setReasonSheet(null)
      setReason('')
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader title="Devis" backHref="/gestion/quotes" />
        <div className="mx-auto max-w-lg space-y-3 px-4 pt-4">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />)}
        </div>
      </div>
    )
  }
  if (!quote) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader title="Devis" backHref="/gestion/quotes" />
        <p className="mx-auto max-w-lg px-4 pt-8 text-center text-slate-500">Devis introuvable.</p>
      </div>
    )
  }

  const st = quote.status

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <AppHeader title={quote.number} backHref="/gestion/quotes" />
      <main className="mx-auto max-w-lg space-y-3 px-4 pt-4">
        {/* Statut + dates */}
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4" data-hpp-quote-detail>
          <div className="flex items-center gap-2">
            <QuoteStatusPill status={st} />
            <span className="font-mono text-sm text-[#0B5FFF]">{quote.number}</span>
          </div>
          <button onClick={() => setMenuOpen((v) => !v)} aria-label="Menu actions" className="rounded-full p-2 hover:bg-slate-100">
            <MoreVertical className="h-5 w-5 text-slate-600" />
          </button>
        </div>
        {menuOpen && (
          <div className="rounded-2xl border border-slate-200 bg-white p-2 text-sm">
            <button className="block w-full rounded-xl p-3 text-left hover:bg-slate-50" onClick={() => { setPdfOpen(true); setMenuOpen(false) }}><FileText className="mr-2 inline h-4 w-4" />Voir PDF</button>
            <button className="block w-full rounded-xl p-3 text-left hover:bg-slate-50" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/gestion/quotes/${id}`); toast.success('Lien copié'); setMenuOpen(false) }}><Copy className="mr-2 inline h-4 w-4" />Copier le lien</button>
            <button className="block w-full rounded-xl p-3 text-left hover:bg-slate-50" onClick={() => { void doAction('duplicate'); setMenuOpen(false) }}>Dupliquer</button>
          </div>
        )}

        {/* Client */}
        <Link href={`/gestion/clients/${quote.client.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Client</p>
          <p className="font-semibold text-slate-900">{quote.client.name}</p>
          <p className="text-xs text-slate-500">{quote.client.email ?? quote.client.phone ?? ''}</p>
        </Link>

        {/* Lignes */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4" data-hpp-quote-lines>
          {quote.lines.map((l) => (
            <div key={l.id} className="flex justify-between border-b border-slate-100 py-2 text-sm last:border-0">
              <div>
                <p className="text-slate-800">{l.description}</p>
                <p className="text-xs text-slate-400">Qté {l.quantity} × {fmtMoney(l.unitPrice, quote.currency)}</p>
              </div>
              <span className="font-medium">{fmtMoney(l.total, quote.currency)}</span>
            </div>
          ))}
        </div>

        {/* Totaux */}
        <TotalSummary
          subtotal={quote.subtotal}
          discount={quote.discount}
          discountType={(quote.discountType as 'PERCENT' | 'FIXED' | null) ?? undefined}
          taxRate={quote.taxRate}
          taxAmount={quote.taxAmount}
          total={quote.total}
          currency={quote.currency}
          exchangeRate={quote.currency === 'CDF' ? (quote.exchangeRate ?? undefined) : undefined}
        />

        {/* Validité */}
        {quote.expiresAt && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <p className="text-xs uppercase text-slate-400">Validité</p>
            <p className="mt-1">Échéance : <strong>{fmtDate(quote.expiresAt)}</strong></p>
            {quote.sentAt && <p className="text-xs text-slate-500">Envoyé le {fmtDate(quote.sentAt)}</p>}
          </div>
        )}

        {/* Refus / annulation */}
        {quote.refusedReason && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <p className="font-medium">Devis refusé</p>
            <p>Motif : {quote.refusedReason}</p>
          </div>
        )}
        {quote.cancelReason && (
          <div className="rounded-2xl border border-slate-200 bg-slate-100 p-4 text-sm text-slate-600">
            <p className="font-medium">Devis annulé</p>
            <p>Motif : {quote.cancelReason}</p>
          </div>
        )}

        {/* Notes */}
        {(quote.notesPublic || quote.notesInternal) && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            {quote.notesPublic && (<><p className="text-xs uppercase text-slate-400">Notes publiques</p><p className="mt-1 text-slate-700">{quote.notesPublic}</p></>)}
            {quote.notesInternal && (<><p className="mt-3 text-xs uppercase text-slate-400">Notes internes</p><p className="mt-1 text-slate-700">{quote.notesInternal}</p></>)}
          </div>
        )}

        {/* Actions contextuelles */}
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto max-w-lg px-4">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg">
            {st === 'DRAFT' && <ActiveTemplateBanner docType="QUOTE" />}
            {st === 'DRAFT' && (
              <>
                <Button className="flex-1 bg-[#0B5FFF] text-white" disabled={busy} onClick={() => doAction('send')} data-hpp-quote-send>
                  <Send className="mr-1 h-4 w-4" /> Envoyer
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => doAction('delete')} className="text-red-600">Supprimer</Button>
              </>
            )}
            {st === 'SENT' && (
              <>
                <Button className="flex-1 bg-green-600 text-white" disabled={busy} onClick={() => doAction('accept')}>Accepter</Button>
                <Button variant="outline" disabled={busy} onClick={() => { setReasonSheet('refuse'); setReason('') }} className="text-red-600">Refuser</Button>
                <Button variant="outline" disabled={busy} onClick={() => doAction('resend')}>Relancer</Button>
                <Button variant="outline" disabled={busy} onClick={() => { setReasonSheet('cancel'); setReason('') }}>Annuler</Button>
              </>
            )}
            {st === 'ACCEPTED' && (
              <Button className="flex-1 bg-[#0B5FFF] text-white" disabled={busy} onClick={() => doAction('to-order')} data-hpp-convert-order>
                Convertir en commande
              </Button>
            )}
            {st === 'REFUSED' && (
              <Button variant="outline" className="flex-1" disabled={busy} onClick={() => doAction('duplicate')}>Dupliquer</Button>
            )}
            {st === 'EXPIRED' && (
              <>
                <Button className="flex-1 bg-[#0B5FFF] text-white" disabled={busy} onClick={() => doAction('resend')}>Relancer</Button>
                <Button variant="outline" disabled={busy} onClick={() => doAction('duplicate')}>Dupliquer</Button>
              </>
            )}
            {st === 'CANCELLED' && <p className="w-full text-center text-sm text-slate-400">Devis annulé — lecture seule</p>}
          </div>
        </div>

        {/* Raison (refus / annulation) */}
        {reasonSheet && (
          <div className="fixed inset-0 z-50 flex items-end bg-black/40" role="dialog" aria-label={reasonSheet === 'refuse' ? 'Motif de refus' : 'Motif d\u2019annulation'}>
            <div className="mx-auto w-full max-w-lg rounded-t-3xl bg-white p-5 pb-8">
              <h3 className="text-base font-semibold">{reasonSheet === 'refuse' ? 'Motif de refus (obligatoire)' : 'Motif d\u2019annulation (obligatoire)'}</h3>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                className="mt-3 w-full rounded-xl border border-slate-200 p-3 text-sm focus:border-[#0B5FFF] focus:outline-none"
                placeholder="Expliquez le motif…"
                data-hpp-reason-input
              />
              <div className="mt-3 flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setReasonSheet(null)}>Annuler</Button>
                <Button className="flex-1 bg-[#0B5FFF] text-white" disabled={busy} onClick={submitReason} data-hpp-reason-confirm>Confirmer</Button>
              </div>
            </div>
          </div>
        )}
      </main>

      {pdfOpen && quote.pdfPath && (
        <PdfViewer url={`/api/gestion/quotes/${id}/pdf`} title={`Devis ${quote.number}`} onClose={() => setPdfOpen(false)} />
      )}
      {pdfOpen && !quote.pdfPath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setPdfOpen(false)}>
          <div className="mx-6 rounded-2xl bg-white p-6 text-center text-sm text-slate-600" data-hpp-pdf-missing>
            Aucun PDF figé pour ce devis — il sera généré lors de l&apos;envoi. (Montant : {fmtMoney(round2(quote.total), quote.currency)})
          </div>
        </div>
      )}
    </div>
  )
}
