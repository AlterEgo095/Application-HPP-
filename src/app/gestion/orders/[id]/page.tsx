'use client'

/** /gestion/orders/[id] — détail commande : transitions, facturation, annulation. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { OrderStatusPill } from '@/components/hpp/commerce/order-status-pill'
import { TotalSummary } from '@/components/hpp/commerce/total-summary'
import { InvoiceStatusPill } from '@/components/hpp/commerce/invoice-status-pill'
import { PaymentMethodBadge } from '@/components/hpp/commerce/payment-method-badge'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'

interface OrderDetail {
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
  confirmedAt: string | null
  startedAt: string | null
  deliveredAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
  createdAt: string
  client: { id: string; name: string; email?: string | null; phone?: string | null }
  quote: { id: string; number: string; status: string } | null
  lines: { id: string; description: string; quantity: number; unitPrice: number; total: number }[]
  invoices: { id: string; number: string | null; status: string; total: number; currency: string; amountPaid: number; issuedAt: string | null }[]
  payments: { id: string; reference: string; amount: number; currency: string; method: string; paidAt: string }[]
  shipments: { id: string; number: string; status: string; origin: string; destination: string }[]
}

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [order, setOrder] = useState<OrderDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ order: OrderDetail }>(`/api/gestion/orders/${id}`)
      setOrder(r.order)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  async function transition(action: 'confirm' | 'start' | 'deliver') {
    setBusy(true)
    try {
      await api(`/api/gestion/orders/${id}/${action}`, { method: 'POST' })
      toast.success({ confirm: 'Commande confirmée', start: 'Commande démarrée', deliver: 'Commande livrée' }[action])
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    const reason = window.prompt('Motif d\u2019annulation (obligatoire) :')
    if (!reason || reason.trim().length < 3) return
    setBusy(true)
    try {
      await api(`/api/gestion/orders/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) })
      toast.success('Commande annulée')
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function invoice() {
    setBusy(true)
    try {
      const r = await api<{ invoice: { id: string; draftRef: string | null } }>(`/api/gestion/orders/${id}/invoice`, { method: 'POST' })
      toast.success('Facture brouillon créée')
      router.push(`/gestion/invoices/${r.invoice.id}`)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader title="Commande" backHref="/gestion/orders" />
        <div className="mx-auto max-w-lg space-y-3 px-4 pt-4">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />)}
        </div>
      </div>
    )
  }
  if (!order) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader title="Commande" backHref="/gestion/orders" />
        <p className="mx-auto max-w-lg px-4 pt-8 text-center text-slate-500">Commande introuvable.</p>
      </div>
    )
  }

  const st = order.status
  const canInvoice = st !== 'CANCELLED' && order.invoices.filter((i) => i.status === 'DRAFT').length === 0

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <AppHeader title={order.number} backHref="/gestion/orders" />
      <main className="mx-auto max-w-lg space-y-3 px-4 pt-4" data-hpp-order-detail>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2">
            <OrderStatusPill status={st} />
            <span className="font-mono text-sm text-[#0B5FFF]">{order.number}</span>
          </div>
          <span className="text-xs text-slate-400">Créée le {fmtDate(order.createdAt)}</span>
        </div>

        <Link href={`/gestion/clients/${order.client.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Client</p>
          <p className="font-semibold text-slate-900">{order.client.name}</p>
        </Link>

        {order.quote && (
          <Link href={`/gestion/quotes/${order.quote.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <p className="text-xs uppercase text-slate-400">Devis source</p>
            <p className="mt-1 font-mono text-[#0B5FFF]">{order.quote.number} <span className="font-sans text-xs text-slate-400">({order.quote.status})</span></p>
          </Link>
        )}

        <div className="rounded-2xl border border-slate-200 bg-white p-4" data-hpp-order-lines>
          {order.lines.map((l) => (
            <div key={l.id} className="flex justify-between border-b border-slate-100 py-2 text-sm last:border-0">
              <div>
                <p className="text-slate-800">{l.description}</p>
                <p className="text-xs text-slate-400">Qté {l.quantity} × {fmtMoney(l.unitPrice, order.currency)}</p>
              </div>
              <span className="font-medium">{fmtMoney(l.total, order.currency)}</span>
            </div>
          ))}
        </div>

        <TotalSummary
          subtotal={order.subtotal}
          discount={order.discount}
          discountType={(order.discountType as 'PERCENT' | 'FIXED' | null) ?? undefined}
          taxRate={order.taxRate}
          taxAmount={order.taxAmount}
          total={order.total}
          currency={order.currency}
          exchangeRate={order.currency === 'CDF' ? (order.exchangeRate ?? undefined) : undefined}
        />

        {/* Factures liées */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Factures liées</p>
          {order.invoices.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">Aucune facture liée</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {order.invoices.map((inv) => (
                <li key={inv.id}>
                  <Link href={`/gestion/invoices/${inv.id}`} className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-sm hover:bg-slate-50">
                    <span className="font-mono text-[#0B5FFF]">{inv.number ?? 'Brouillon'}</span>
                    <span className="flex items-center gap-2">
                      <span className="font-medium">{fmtMoney(inv.total, inv.currency)}</span>
                      <InvoiceStatusPill status={inv.status} amountPaid={inv.amountPaid} total={inv.total} dueAt={null} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Paiements liés */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Paiements liés</p>
          {order.payments.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">Aucun paiement lié</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {order.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-sm">
                  <span className="flex items-center gap-2"><PaymentMethodBadge method={p.method} /> <span className="font-mono text-xs text-slate-500">{p.reference}</span></span>
                  <span className="font-medium text-green-700">+ {fmtMoney(p.amount, p.currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Expéditions liées */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Expéditions liées</p>
          {order.shipments.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">Aucune expédition liée</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm">
              {order.shipments.map((s) => (
                <li key={s.id} className="flex justify-between">
                  <span className="font-mono">{s.number}</span>
                  <span className="text-slate-500">{s.origin} → {s.destination} · {s.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Timeline */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
          <p className="text-xs uppercase text-slate-400">Chronologie</p>
          <ul className="mt-2 space-y-1.5 text-slate-600">
            <li>Créée : {fmtDate(order.createdAt)}</li>
            {order.confirmedAt && <li>Confirmée : {fmtDate(order.confirmedAt)}</li>}
            {order.startedAt && <li>Démarrée : {fmtDate(order.startedAt)}</li>}
            {order.deliveredAt && <li>Livrée : {fmtDate(order.deliveredAt)}</li>}
            {order.cancelledAt && <li className="text-red-600">Annulée : {fmtDate(order.cancelledAt)} — {order.cancelReason}</li>}
          </ul>
        </div>

        {/* Actions */}
        <div className="fixed inset-x-0 bottom-4 z-40 mx-auto max-w-lg px-4">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg">
            {st === 'PENDING' && (
              <>
                <Button className="flex-1 bg-[#0B5FFF] text-white" disabled={busy} onClick={() => transition('confirm')} data-hpp-order-confirm>Confirmer</Button>
                <Button variant="outline" disabled={busy} onClick={cancel} className="text-red-600">Annuler</Button>
              </>
            )}
            {st === 'CONFIRMED' && (
              <>
                <Button className="flex-1 bg-[#0B5FFF] text-white" disabled={busy} onClick={() => transition('start')}>Démarrer</Button>
                <Button variant="outline" disabled={busy} onClick={cancel} className="text-red-600">Annuler</Button>
              </>
            )}
            {st === 'IN_PROGRESS' && (
              <Button className="flex-1 bg-green-600 text-white" disabled={busy} onClick={() => transition('deliver')} data-hpp-order-deliver>Marquer livrée</Button>
            )}
            {canInvoice && st !== 'CANCELLED' && (
              <Button variant="outline" className="flex-1" disabled={busy} onClick={invoice} data-hpp-order-invoice>Facturer</Button>
            )}
            {st === 'CANCELLED' && <p className="w-full text-center text-sm text-slate-400">Commande annulée — lecture seule</p>}
          </div>
        </div>
      </main>
    </div>
  )
}
