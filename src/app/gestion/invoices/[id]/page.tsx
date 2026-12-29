'use client'

/**
 * /gestion/invoices/[id] — détail facture (CRITIQUE LÉGAL) :
 * immuabilité ISSUED (badge + actions restreintes), émission/VOID, paiements, PDF figé.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { Lock } from 'lucide-react'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { InvoiceStatusPill } from '@/components/hpp/commerce/invoice-status-pill'
import { TotalSummary } from '@/components/hpp/commerce/total-summary'
import { PdfViewer } from '@/components/hpp/commerce/pdf-viewer'
import { PaymentDialog, type PaymentSubmitPayload } from '@/components/hpp/commerce/payment-dialog'
import { InvoiceVoidDialog } from '@/components/hpp/commerce/invoice-void-dialog'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'

interface InvoiceDetail {
  id: string
  number: string | null
  draftRef: string | null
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
  notesInternal: string | null
  notesPublic: string | null
  issuedAt: string | null
  dueAt: string | null
  voidedAt: string | null
  voidReason: string | null
  pdfPath: string | null
  voidPdfPath: string | null
  client: { id: string; name: string; email?: string | null; address?: string | null; nif?: string | null; rccm?: string | null }
  order: { id: string; number: string; status: string } | null
  lines: { id: string; description: string; quantity: number; unitPrice: number; total: number }[]
  payments: { id: string; reference: string; amount: number; currency: string; method: string; status: string; paidAt: string; cancelReason?: string | null }[]
}

interface InvoiceOption { id: string; number: string; total: number; amountPaid: number; currency: string; dueAt?: string | null }

export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [pdfOpen, setPdfOpen] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [voidOpen, setVoidOpen] = useState(false)
  const [legalMissing, setLegalMissing] = useState<string[] | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ invoice: InvoiceDetail }>(`/api/gestion/invoices/${id}`)
      setInvoice(r.invoice)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
    // Phase 7.5 B-7 : statut NIF/RCCM pour le warning avant émission
    api<{ legalComplete: boolean; missing: string[] }>('/api/gestion/settings/legal-status')
      .then((s) => setLegalMissing(s.legalComplete ? [] : s.missing))
      .catch(() => setLegalMissing(null))
  }, [load])

  async function doIssue() {
    setBusy(true)
    try {
      const r = await api<{ invoice: { number: string | null } }>(`/api/gestion/invoices/${id}/issue`, { method: 'POST' })
      toast.success(`Facture émise : ${r.invoice.number} — PDF figé et immuable`)
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function doVoid(reason: string) {
    setBusy(true)
    try {
      await api(`/api/gestion/invoices/${id}/void`, { method: 'POST', body: JSON.stringify({ reason }) })
      toast.success('Facture annulée (VOID) — numéro conservé')
      setVoidOpen(false)
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function submitPayment(payload: PaymentSubmitPayload) {
    try {
      const body = { clientId: invoice!.client.id, invoiceId: payload.invoiceId, amount: payload.amount, currency: payload.currency, method: payload.method, externalRef: payload.externalRef ?? undefined, paidAt: payload.paidAt ?? undefined, notes: payload.notes ?? undefined }
      await api('/api/gestion/payments', { method: 'POST', body: JSON.stringify(body) })
      toast.success('Paiement enregistré')
      setPayOpen(false)
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      throw e
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader title="Facture" backHref="/gestion/invoices" />
        <div className="mx-auto max-w-lg space-y-3 px-4 pt-4">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />)}
        </div>
      </div>
    )
  }
  if (!invoice) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader title="Facture" backHref="/gestion/invoices" />
        <p className="mx-auto max-w-lg px-4 pt-8 text-center text-slate-500">Facture introuvable.</p>
      </div>
    )
  }

  const st = invoice.status
  const balance = Math.round((invoice.total - invoice.amountPaid) * 100) / 100
  const completedPayments = invoice.payments.filter((p) => p.status === 'COMPLETED')
  const invoiceOption: InvoiceOption = {
    id: invoice.id,
    number: invoice.number ?? invoice.draftRef ?? 'Brouillon',
    total: invoice.total,
    amountPaid: invoice.amountPaid,
    currency: invoice.currency,
    dueAt: invoice.dueAt,
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <AppHeader title={invoice.number ?? 'Brouillon'} backHref="/gestion/invoices" />
      <main className="mx-auto max-w-lg space-y-3 px-4 pt-4" data-hpp-invoice-detail>
        {/* Statut + immuabilité */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <InvoiceStatusPill status={st} amountPaid={invoice.amountPaid} total={invoice.total} dueAt={invoice.dueAt} />
            <span className="font-mono text-sm text-[#0B5FFF]" data-hpp-invoice-ref>{invoice.number ?? invoice.draftRef}</span>
            {(st === 'ISSUED' || st === 'VOID') && (
              <span className="ml-auto flex items-center gap-1 rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-500" data-hpp-invoice-immutable>
                <Lock className="h-3 w-3" /> {st === 'ISSUED' ? 'Immuable' : 'Annulée'}
              </span>
            )}
          </div>
          {st === 'DRAFT' && <p className="mt-2 text-xs text-slate-500">Brouillon — le numéro légal FAC-* sera attribué à l&apos;émission (définitif).</p>}
        </div>

        {/* VOID */}
        {st === 'VOID' && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4" data-hpp-invoice-void-banner>
            <p className="font-semibold text-red-700">Facture annulée</p>
            <p className="text-sm text-red-600">Motif : {invoice.voidReason}</p>
            {invoice.voidedAt && <p className="text-xs text-red-500">Le {fmtDate(invoice.voidedAt)} — le numéro reste consommé, jamais réutilisé.</p>}
          </div>
        )}

        {/* Client */}
        <Link href={`/gestion/clients/${invoice.client.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Client</p>
          <p className="font-semibold text-slate-900">{invoice.client.name}</p>
          <p className="text-xs text-slate-500">{invoice.client.address ?? ''}{invoice.client.nif ? ` · NIF ${invoice.client.nif}` : ''}{invoice.client.rccm ? ` · RCCM ${invoice.client.rccm}` : ''}</p>
        </Link>

        {/* Commande source */}
        {invoice.order && (
          <Link href={`/gestion/orders/${invoice.order.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <p className="text-xs uppercase text-slate-400">Commande source</p>
            <p className="mt-1 font-mono text-[#0B5FFF]">{invoice.order.number}</p>
          </Link>
        )}

        {/* Lignes */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4" data-hpp-invoice-lines>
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

        {/* Dates + solde */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm" data-hpp-invoice-balance>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="text-xs uppercase text-slate-400">Émission</p>
              <p>{invoice.issuedAt ? fmtDate(invoice.issuedAt) : '—'}</p>
            </div>
            <div>
              <p className="text-xs uppercase text-slate-400">Échéance</p>
              <p>{invoice.dueAt ? fmtDate(invoice.dueAt) : '—'}</p>
            </div>
          </div>
          <div className="mt-3 rounded-xl bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Montant total : <strong>{fmtMoney(invoice.total, invoice.currency)}</strong></p>
            <p className="text-xs text-slate-500">Déjà payé : <strong>{fmtMoney(invoice.amountPaid, invoice.currency)}</strong></p>
            <p className="text-sm font-semibold text-slate-800">Reste à payer : <strong>{fmtMoney(balance, invoice.currency)}</strong></p>
          </div>
        </div>

        {/* Warning B-7 : NIF/RCCM non configurés (documents futurs à compléter) */}
        {st === 'DRAFT' && legalMissing && legalMissing.length > 0 && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800" data-testid="invoice-legal-warning">
            <p className="font-semibold">⚠ {legalMissing.join(' / ')} non configuré(s)</p>
            <p className="mt-1 text-xs">
              La facture sera émise avec le bandeau « à compléter ». Renseignez NIF/RCCM dans{' '}
              <a href="/gestion/more/settings" className="font-semibold underline">Configuration</a> — les PDFs déjà émis restent immuables.
            </p>
          </div>
        )}

        {/* Paiements liés */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Paiements ({completedPayments.length})</p>
          {invoice.payments.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">Aucun paiement</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {invoice.payments.map((p) => (
                <li key={p.id} className={`flex items-center justify-between rounded-xl border p-3 text-sm ${p.status === 'CANCELLED' ? 'border-red-100 bg-red-50/50 line-through decoration-red-400' : 'border-slate-100'}`} data-hpp-payment-row>
                  <div>
                    <p className="font-mono text-xs text-slate-500" data-hpp-payment-ref>{p.reference}</p>
                    <p className="text-xs text-slate-400">{fmtDate(p.paidAt)}{p.cancelReason ? ` — ${p.cancelReason}` : ''}</p>
                  </div>
                  <span className={`font-medium ${p.status === 'CANCELLED' ? 'text-red-500' : 'text-green-700'}`} data-hpp-payment-amount>
                    {fmtMoney(p.amount, p.currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Notes */}
        {(invoice.notesPublic || invoice.notesInternal) && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            {invoice.notesPublic && (<><p className="text-xs uppercase text-slate-400">Notes publiques</p><p className="mt-1 text-slate-700">{invoice.notesPublic}</p></>)}
            {invoice.notesInternal && (<><p className="mt-3 text-xs uppercase text-slate-400">Notes internes</p><p className="mt-1 text-slate-700">{invoice.notesInternal}</p></>)}
          </div>
        )}

        {/* Actions */}
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto max-w-lg px-4">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg">
            {st === 'DRAFT' && (
              <Button className="flex-1 bg-[#0B5FFF] text-white" disabled={busy} onClick={doIssue} data-hpp-invoice-issue>
                Émettre la facture (numéro définitif)
              </Button>
            )}
            {st === 'ISSUED' && (
              <>
                <Button variant="outline" onClick={() => setPdfOpen(true)} data-hpp-invoice-view-pdf>Voir PDF</Button>
                <Button className="flex-1 bg-green-600 text-white" disabled={busy || balance <= 0} onClick={() => setPayOpen(true)} data-hpp-invoice-payment-btn>
                  {balance <= 0 ? 'Payée' : 'Enregistrer un paiement'}
                </Button>
                <Button variant="outline" className="text-red-600" disabled={busy} onClick={() => setVoidOpen(true)}>Annuler (VOID)</Button>
              </>
            )}
            {st === 'VOID' && (
              <Button variant="outline" className="flex-1" onClick={() => setPdfOpen(true)} data-hpp-invoice-view-pdf>Voir PDF annulé</Button>
            )}
          </div>
        </div>
      </main>

      {/* PDF viewer : original ou VOID */}
      {pdfOpen && st === 'VOID' && invoice.voidPdfPath && (
        <PdfViewer url={`/api/gestion/invoices/${id}/pdf?version=void`} title={`Facture ${invoice.number} — ANNULÉE`} onClose={() => setPdfOpen(false)} />
      )}
      {pdfOpen && !(st === 'VOID' && invoice.voidPdfPath) && (
        <PdfViewer url={`/api/gestion/invoices/${id}/pdf`} title={`Facture ${invoice.number ?? ''}`} onClose={() => setPdfOpen(false)} />
      )}

      {/* Paiement */}
      <PaymentDialog
        open={payOpen}
        onOpenChange={setPayOpen}
        invoices={[invoiceOption]}
        preselectedInvoiceId={invoice.id}
        onSubmit={submitPayment}
      />

      {/* VOID */}
      <InvoiceVoidDialog
        open={voidOpen}
        onOpenChange={setVoidOpen}
        invoiceRef={invoice.number ?? undefined}
        onConfirm={doVoid}
        loading={busy}
      />
    </div>
  )
}
