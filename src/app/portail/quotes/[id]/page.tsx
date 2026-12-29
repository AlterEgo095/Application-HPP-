'use client'

/** /portail/quotes/[id] — détail devis client : lignes, totaux, PDF, accepter/refuser (§3.4). */
import { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { QuoteStatusPill } from '@/components/hpp/commerce/quote-status-pill'
import { TotalSummary } from '@/components/hpp/commerce/total-summary'
import { QuoteAcceptDialog } from '@/components/hpp/commerce/quote-accept-dialog'
import { QuoteRefuseDialog } from '@/components/hpp/commerce/quote-refuse-dialog'
import { PdfViewer } from '@/components/hpp/commerce/pdf-viewer'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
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
  notesPublic: string | null
  expiresAt: string | null
  sentAt: string | null
  acceptedAt: string | null
  refusedAt: string | null
  refusedReason: string | null
  pdfPath: string | null
  expired: boolean
  lines: { id: string; description: string; quantity: number; unitPrice: number; total: number }[]
}

export default function PortailQuoteDetail() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [quote, setQuote] = useState<QuoteDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [acceptOpen, setAcceptOpen] = useState(false)
  const [refuseOpen, setRefuseOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pdfOpen, setPdfOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ quote: QuoteDetail }>(`/api/portail/quotes/${id}`)
      setQuote(r.quote)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      router.replace('/portail/quotes')
    } finally {
      setLoading(false)
    }
  }, [id, router])

  useEffect(() => {
    void load()
  }, [load])

  async function doAccept() {
    setBusy(true)
    try {
      await api(`/api/portail/quotes/${id}/accept`, { method: 'POST' })
      toast.success('Devis accepté — HPP vous contactera pour la commande')
      setAcceptOpen(false)
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function doRefuse(reason: string) {
    setBusy(true)
    try {
      await api(`/api/portail/quotes/${id}/refuse`, { method: 'POST', body: JSON.stringify({ reason }) })
      toast.success('Devis refusé')
      setRefuseOpen(false)
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader title="Devis" backHref="/portail/quotes" />
        <div className="mx-auto max-w-lg space-y-3 px-4 pt-4">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />)}
        </div>
      </div>
    )
  }
  if (!quote) return null

  const canAct = quote.status === 'SENT' && !quote.expired

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <AppHeader title={quote.number} backHref="/portail/quotes" />
      <main className="mx-auto max-w-lg space-y-3 px-4 pt-4" data-hpp-portail-quote-detail>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
          <QuoteStatusPill status={quote.status} />
          <span className="font-mono text-sm text-slate-600">{quote.number}</span>
        </div>

        {quote.expired && quote.status === 'SENT' && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800" data-hpp-quote-expired-banner>
            Ce devis a expiré le {quote.expiresAt ? fmtDate(quote.expiresAt) : ''}. Contactez HPP pour une nouvelle offre.
          </div>
        )}
        {quote.status === 'ACCEPTED' && (
          <div className="rounded-2xl border border-green-200 bg-green-50 p-4 text-sm font-medium text-green-800" data-hpp-quote-accepted-banner>
            Devis accepté — HPP vous contactera pour la commande.
          </div>
        )}
        {quote.status === 'REFUSED' && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" data-hpp-quote-refused-banner>
            Devis refusé — motif : {quote.refusedReason}
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-4" data-hpp-portail-quote-lines>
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

        {quote.notesPublic && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <p className="text-xs uppercase text-slate-400">Notes</p>
            <p className="mt-1 text-slate-700">{quote.notesPublic}</p>
          </div>
        )}
        {quote.expiresAt && (
          <p className="text-center text-xs text-slate-500">
            Valable jusqu&apos;au {fmtDate(quote.expiresAt)}
          </p>
        )}

        {/* Actions */}
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto max-w-lg px-4">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg">
            {quote.pdfPath && (
              <Button variant="outline" onClick={() => setPdfOpen(true)} data-hpp-portail-quote-pdf>Voir PDF</Button>
            )}
            {canAct && (
              <>
                <Button className="flex-1 bg-green-600 text-white" onClick={() => setAcceptOpen(true)} data-hpp-quote-accept-btn>Accepter</Button>
                <Button variant="outline" className="text-red-600" onClick={() => setRefuseOpen(true)} data-hpp-quote-refuse-btn>Refuser</Button>
              </>
            )}
            {!canAct && quote.status !== 'ACCEPTED' && quote.status !== 'REFUSED' && quote.expired && (
              <a href="/contact" className="flex-1 rounded-xl border border-slate-300 py-2.5 text-center text-sm">Contacter HPP</a>
            )}
          </div>
        </div>
      </main>

      <QuoteAcceptDialog
        open={acceptOpen}
        onOpenChange={setAcceptOpen}
        quoteRef={quote.number}
        total={quote.total}
        currency={quote.currency}
        onConfirm={doAccept}
        loading={busy}
      />
      <QuoteRefuseDialog
        open={refuseOpen}
        onOpenChange={setRefuseOpen}
        quoteRef={quote.number}
        onConfirm={doRefuse}
        loading={busy}
      />
      {pdfOpen && quote.pdfPath && (
        <PdfViewer url={`/api/portail/quotes/${id}/pdf`} title={`Devis ${quote.number}`} onClose={() => setPdfOpen(false)} />
      )}
    </div>
  )
}
