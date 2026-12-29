'use client'

/** /portail/invoices/[id] — détail facture client : lignes, solde, paiements, PDF figé. */
import { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { InvoiceStatusPill } from '@/components/hpp/commerce/invoice-status-pill'
import { TotalSummary } from '@/components/hpp/commerce/total-summary'
import { PaymentMethodBadge } from '@/components/hpp/commerce/payment-method-badge'
import { PdfViewer } from '@/components/hpp/commerce/pdf-viewer'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'

interface InvoiceDetail {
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
  amountPaid: number
  balance: number
  notesPublic: string | null
  issuedAt: string | null
  dueAt: string | null
  voidedAt: string | null
  voidReason: string | null
  lines: { id: string; description: string; quantity: number; unitPrice: number; total: number }[]
  payments: { id: string; reference: string; amount: number; currency: string; method: string; paidAt: string }[]
}

export default function PortailInvoiceDetail() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null)
  const [pdfOpen, setPdfOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ invoice: InvoiceDetail }>(`/api/portail/invoices/${id}`)
      setInvoice(r.invoice)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      router.replace('/portail/invoices')
    }
  }, [id, router])

  useEffect(() => {
    // Appel asynchrone (les setStates de load sont tous post-await) — évite le rendu en cascade
    const t = setTimeout(() => {
      void load()
    }, 0)
    return () => clearTimeout(t)
  }, [load])

  if (!invoice) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader title="Facture" backHref="/portail/invoices" />
        <div className="mx-auto max-w-lg space-y-3 px-4 pt-4">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />)}
        </div>
      </div>
    )
  }

  const isVoid = invoice.status === 'VOID'

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <AppHeader title={invoice.number} backHref="/portail/invoices" />
      <main className="mx-auto max-w-lg space-y-3 px-4 pt-4" data-hpp-portail-invoice-detail>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
          <InvoiceStatusPill status={invoice.status} amountPaid={invoice.amountPaid} total={invoice.total} dueAt={invoice.dueAt} />
          <span className="font-mono text-sm text-slate-600">{invoice.number}</span>
        </div>

        {isVoid && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4" data-hpp-portail-invoice-void-banner>
            <p className="font-semibold text-red-700">Facture annulée</p>
            <p className="text-sm text-red-600">Motif : {invoice.voidReason}</p>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-4" data-hpp-portail-invoice-lines>
          {invoice.lines.map((l) => (
            <div key={l.id} className="flex justify-between border-b border-slate-100 py-2 text-sm last:border-0">
              <div>
                <p className="text-slate-800">{l.description}</p>
                <p className="text-xs text-slate-400">Qté {l.quantity} × {fmtMoney(l.unitPrice, invoice.currency)}</p>
              </div>
              <span className="font-medium">{fmtMoney(l.total, invoice.currency)}</span>
            </div>
          ))}
        </div>

        <TotalSummary
          subtotal={invoice.subtotal}
          discount={invoice.discount}
          discountType={(invoice.discountType as 'PERCENT' | 'FIXED' | null) ?? undefined}
          taxRate={invoice.taxRate}
          taxAmount={invoice.taxAmount}
          total={invoice.total}
          currency={invoice.currency}
          exchangeRate={invoice.currency === 'CDF' ? (invoice.exchangeRate ?? undefined) : undefined}
        />

        {/* Solde */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm" data-hpp-portail-invoice-balance>
          <p className="text-xs text-slate-500">Montant total : <strong>{fmtMoney(invoice.total, invoice.currency)}</strong></p>
          <p className="text-xs text-slate-500">Déjà payé : <strong>{fmtMoney(invoice.amountPaid, invoice.currency)}</strong></p>
          <p className="text-sm font-semibold text-slate-800">Reste à payer : <strong>{fmtMoney(invoice.balance, invoice.currency)}</strong></p>
          <p className="mt-2 text-xs text-slate-400">Émise le {invoice.issuedAt ? fmtDate(invoice.issuedAt) : '—'}{invoice.dueAt ? ` · échéance ${fmtDate(invoice.dueAt)}` : ''}</p>
        </div>

        {/* Paiements */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Paiements ({invoice.payments.length})</p>
          {invoice.payments.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">Aucun paiement enregistré</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {invoice.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-sm" data-hpp-portail-payment-row>
                  <span className="flex items-center gap-2">
                    <PaymentMethodBadge method={p.method} />
                    <span className="font-mono text-xs text-slate-500">{p.reference}</span>
                    <span className="text-xs text-slate-400">{fmtDate(p.paidAt)}</span>
                  </span>
                  <span className="font-medium text-green-700">+ {fmtMoney(p.amount, p.currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {invoice.notesPublic && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <p className="text-xs uppercase text-slate-400">Notes</p>
            <p className="mt-1 text-slate-700">{invoice.notesPublic}</p>
          </div>
        )}

        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto max-w-lg px-4">
          <div className="flex gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg">
            <Button className="flex-1 bg-[#0B5FFF] text-white" onClick={() => setPdfOpen(true)} data-hpp-portail-invoice-pdf>
              {isVoid ? 'Voir le PDF annulé' : 'Voir le PDF'}
            </Button>
          </div>
        </div>
      </main>

      {pdfOpen && (
        <PdfViewer url={`/api/portail/invoices/${id}/pdf`} title={`Facture ${invoice.number}`} onClose={() => setPdfOpen(false)} />
      )}
    </div>
  )
}
