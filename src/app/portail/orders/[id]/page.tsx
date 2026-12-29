'use client'

/** /portail/orders/[id] — détail commande client : lignes, factures, paiements liés. */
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
  notesPublic: string | null
  createdAt: string
  quote: { id: string; number: string } | null
  lines: { id: string; description: string; quantity: number; unitPrice: number; total: number }[]
  invoices: { id: string; number: string | null; status: string; total: number; currency: string; amountPaid: number; issuedAt: string | null }[]
  payments: { id: string; reference: string; amount: number; currency: string; method: string; paidAt: string }[]
}

export default function PortailOrderDetail() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [order, setOrder] = useState<OrderDetail | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ order: OrderDetail }>(`/api/portail/orders/${id}`)
      setOrder(r.order)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      router.replace('/portail/orders')
    }
  }, [id, router])

  useEffect(() => {
    // Appel asynchrone (les setStates de load sont tous post-await) — évite le rendu en cascade
    const t = setTimeout(() => {
      void load()
    }, 0)
    return () => clearTimeout(t)
  }, [load])

  if (!order) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader title="Commande" backHref="/portail/orders" />
        <div className="mx-auto max-w-lg space-y-3 px-4 pt-4">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70" />)}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <AppHeader title={order.number} backHref="/portail/orders" />
      <main className="mx-auto max-w-lg space-y-3 px-4 pt-4" data-hpp-portail-order-detail>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
          <OrderStatusPill status={order.status} />
          <span className="font-mono text-sm text-slate-600">{order.number}</span>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4" data-hpp-portail-order-lines>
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

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Factures liées</p>
          {order.invoices.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">Aucune facture</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {order.invoices.map((inv) => (
                <li key={inv.id}>
                  <Link href={`/portail/invoices/${inv.id}`} className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-sm hover:bg-slate-50">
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

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase text-slate-400">Paiements liés</p>
          {order.payments.length === 0 ? (
            <p className="mt-2 text-sm text-slate-400">Aucun paiement</p>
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

        {order.notesPublic && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
            <p className="text-xs uppercase text-slate-400">Notes</p>
            <p className="mt-1 text-slate-700">{order.notesPublic}</p>
          </div>
        )}
        <p className="text-center text-xs text-slate-400">Créée le {fmtDate(order.createdAt)}</p>
      </main>
    </div>
  )
}
