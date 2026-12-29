'use client'

/** /gestion/payments — liste paiements + enregistrement (§3.11). Annulation = ADMIN only (détail facture). */
import { useEffect, useState } from 'react'
import { Plus, Search, SlidersHorizontal, Banknote, X } from 'lucide-react'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { EmptyState } from '@/components/hpp/empty-state'
import { PaymentRow, type PaymentRowData } from '@/components/hpp/commerce/payment-row'
import { PaymentDialog, type PaymentSubmitPayload } from '@/components/hpp/commerce/payment-dialog'
import { useCommerceList } from '@/components/hpp/commerce/use-commerce-list'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'

type PaymentItem = PaymentRowData

interface InvoiceOption { id: string; number: string; total: number; amountPaid: number; currency: string; dueAt?: string | null }

export default function PaymentsPage() {
  const [sheetOpen, setSheetOpen] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [invoiceOptions, setInvoiceOptions] = useState<InvoiceOption[]>([])
  const [clientId, setClientId] = useState<string | null>(null)
  const [clientName, setClientName] = useState('')
  const [clientQuery, setClientQuery] = useState('')
  const [clients, setClients] = useState<{ id: string; name: string }[]>([])
  const list = useCommerceList<PaymentItem>('/api/gestion/payments')

  // Factures ISSUED non soldées pour le client choisi
  useEffect(() => {
    if (!clientId) return
    let cancelled = false
    api<{ items: InvoiceOption[] }>(`/api/gestion/invoices?status=ISSUED&clientId=${clientId}&limit=50`)
      .then((r) => {
        if (!cancelled) setInvoiceOptions(r.items.filter((i) => i.amountPaid < i.total))
      })
      .catch(() => {
        if (!cancelled) setInvoiceOptions([])
      })
    return () => {
      cancelled = true
    }
  }, [clientId, payOpen])

  useEffect(() => {
    const t = setTimeout(() => {
      if (clientQuery.trim().length < 2) { setClients([]); return }
      fetch(`/api/gestion/clients?search=${encodeURIComponent(clientQuery.trim())}&limit=10`)
        .then((r) => r.json())
        .then((d: { items?: { id: string; name: string }[] }) => setClients(d.items ?? []))
        .catch(() => setClients([]))
    }, 300)
    return () => clearTimeout(t)
  }, [clientQuery])

  async function submitPayment(payload: PaymentSubmitPayload) {
    if (!clientId) {
      toast.error('Sélectionnez un client')
      throw new Error('CLIENT_REQUIRED')
    }
    try {
      await api('/api/gestion/payments', {
        method: 'POST',
        body: JSON.stringify({ clientId, invoiceId: payload.invoiceId || undefined, amount: payload.amount, currency: payload.currency, method: payload.method, externalRef: payload.externalRef ?? undefined, paidAt: payload.paidAt ?? undefined, notes: payload.notes ?? undefined }),
      })
      toast.success('Paiement enregistré')
      setPayOpen(false)
      setClientId(null)
      setClientName('')
      setClientQuery('')
      list.refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      throw e
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <AppHeader title="Paiements" backHref="/gestion/more" />
      <div className="mx-auto w-full max-w-lg px-4 pt-3 lg:max-w-4xl">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={list.search}
              onChange={(e) => list.setSearch(e.target.value)}
              placeholder="Référence, client, réf externe…"
              aria-label="Rechercher un paiement"
              data-hpp-payments-search
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-navy-500 focus:outline-none"
            />
          </div>
          <button
            onClick={() => setSheetOpen(true)}
            aria-label="Filtres"
            className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500" data-hpp-payments-total>{list.total} paiements</p>
      </div>

      <main className="mx-auto w-full max-w-lg px-4 pt-3 lg:max-w-4xl" data-hpp-payments-list>
        {list.loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-200/70" />)}
          </div>
        ) : list.error ? (
          <EmptyState icon={Banknote} title="Erreur de chargement" description={list.error} />
        ) : list.items.length === 0 ? (
          <EmptyState icon={Banknote} title="Aucun paiement" description="Enregistrez le premier paiement reçu" />
        ) : (
          <ul className="space-y-2">
            {list.items.map((p) => (
              <li key={p.id}>
                <PaymentRow
                  payment={p}
                  onOpenInvoice={p.invoice ? () => { window.location.href = `/gestion/invoices/${p.invoice!.id}` } : undefined}
                />
              </li>
            ))}
          </ul>
        )}
        {list.hasMore && (
          <div className="mt-3 flex justify-center">
            <Button variant="outline" onClick={list.loadMore} disabled={list.loadingMore}>{list.loadingMore ? 'Chargement…' : 'Charger plus'}</Button>
          </div>
        )}
      </main>

      <button
        onClick={() => setPayOpen(true)}
        aria-label="Enregistrer un paiement"
        className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-navy-500 text-white shadow-lg active:scale-95 transition-transform"
      >
        <Plus className="h-6 w-6" />
      </button>

      {sheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setSheetOpen(false)} role="dialog" aria-label="Filtres paiements">
          <div className="mx-auto w-full max-w-lg rounded-t-3xl bg-white p-5 pb-8" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Filtres</h3>
              <Button variant="ghost" size="sm" onClick={() => setSheetOpen(false)} aria-label="Fermer"><X className="h-4 w-4" /></Button>
            </div>
            <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Méthode</p>
            <div className="flex flex-wrap gap-2">
              {['ALL', 'M_PESA', 'ORANGE', 'AIRTEL', 'VIREMENT', 'CASH', 'AUTRE'].map((m) => (
                <button
                  key={m}
                  onClick={() => list.setFilters({ method: m })}
                  className={`rounded-full border px-3 py-1.5 text-sm ${((list.filters.method ?? 'ALL') === m) ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {m === 'ALL' ? 'Toutes' : m}
                </button>
              ))}
            </div>
            <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Devise</p>
            <div className="flex flex-wrap gap-2">
              {['ALL', 'USD', 'CDF'].map((c) => (
                <button
                  key={c}
                  onClick={() => list.setFilters({ currency: c })}
                  className={`rounded-full border px-4 py-1.5 text-sm ${((list.filters.currency ?? 'ALL') === c) ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {c === 'ALL' ? 'Toutes' : c}
                </button>
              ))}
            </div>
            <div className="mt-5">
              <Button variant="outline" className="w-full" onClick={() => { list.resetFilters(); setSheetOpen(false) }}>Réinitialiser</Button>
            </div>
          </div>
        </div>
      )}

      <PaymentDialog
        open={payOpen}
        onOpenChange={(v) => { setPayOpen(v); if (!v) { setClientId(null); setClientName(''); setClientQuery('') } }}
        invoices={invoiceOptions}
        preselectedInvoiceId={undefined}
        onSubmit={submitPayment}
      />

      {/* Sélection du client avant le dialog paiement */}
      {payOpen && !clientId && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40">
          <div className="mx-auto w-full max-w-lg rounded-t-3xl bg-white p-5 pb-8">
            <h3 className="text-base font-semibold">Sélectionner le client</h3>
            <input
              value={clientQuery}
              onChange={(e) => setClientQuery(e.target.value)}
              placeholder="Nom, email du client…"
              className="mt-3 w-full rounded-xl border border-slate-200 py-2.5 px-3 text-sm focus:border-navy-500 focus:outline-none"
              aria-label="Rechercher le client du paiement"
            />
            <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto">
              {clients.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => { setClientId(c.id); setClientName(c.name) }}
                    className="w-full rounded-xl border border-slate-200 p-3 text-left text-sm hover:bg-slate-50"
                  >
                    {c.name}
                  </button>
                </li>
              ))}
            </ul>
            {clientId && <p className="mt-2 text-sm text-green-700">Client : {clientName} ✓</p>}
          </div>
        </div>
      )}
    </div>
  )
}
