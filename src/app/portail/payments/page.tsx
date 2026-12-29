'use client'

/** /portail/payments — paiements du client (lecture seule, §3.13). */
import { useEffect, useState } from 'react'
import { Banknote } from 'lucide-react'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { PaymentMethodBadge } from '@/components/hpp/commerce/payment-method-badge'

interface PaymentRow {
  id: string
  reference: string
  amount: number
  currency: string
  method: string
  paidAt: string
  invoice?: { id: string; number: string } | null
  order?: { id: string; number: string } | null
}

export default function PortailPayments() {
  const [items, setItems] = useState<PaymentRow[] | null>(null)

  useEffect(() => {
    api<{ items: PaymentRow[] }>('/api/portail/payments?limit=50').then((d) => setItems(d.items)).catch(() => setItems([]))
  }, [])

  return (
    <div className="space-y-4" data-hpp-portail-payments-list>
      <h1 className="text-xl font-bold text-slate-900">Mes paiements</h1>
      {items === null ? (
        <SkeletonList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState icon={Banknote} title="Aucun paiement" description="Les paiements enregistrés par HPP apparaîtront ici." />
      ) : (
        <ul className="space-y-3">
          {items.map((p) => (
            <li key={p.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-hpp-portail-payment-row>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <PaymentMethodBadge method={p.method} />
                  <span className="font-mono text-sm text-slate-600">{p.reference}</span>
                </span>
                <span className="text-lg font-bold text-green-700">+ {fmtMoney(p.amount, p.currency)}</span>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Payé le {fmtDate(p.paidAt)}
                {p.invoice ? ` · facture ${p.invoice.number}` : ''}
                {p.order ? ` · commande ${p.order.number}` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
