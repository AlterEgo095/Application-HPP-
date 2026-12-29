'use client'

/** /portail/orders — commandes du client (lecture seule, §3.8). */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ShoppingCart } from 'lucide-react'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { OrderStatusPill } from '@/components/hpp/commerce/order-status-pill'

interface OrderRow {
  id: string
  number: string
  status: string
  currency: string
  total: number
  createdAt: string
  quote?: { id: string; number: string } | null
  _count?: { invoices: number; payments: number }
}

export default function PortailOrders() {
  const [items, setItems] = useState<OrderRow[] | null>(null)

  useEffect(() => {
    api<{ items: OrderRow[] }>('/api/portail/orders?limit=50').then((d) => setItems(d.items)).catch(() => setItems([]))
  }, [])

  return (
    <div className="space-y-4" data-hpp-portail-orders-list>
      <h1 className="text-xl font-bold text-slate-900">Mes commandes</h1>
      {items === null ? (
        <SkeletonList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState icon={ShoppingCart} title="Aucune commande" description="Vos commandes confirmées par HPP apparaîtront ici." />
      ) : (
        <ul className="space-y-3">
          {items.map((o) => (
            <li key={o.id} data-hpp-portail-order-row>
              <Link href={`/portail/orders/${o.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm active:bg-slate-50">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold text-slate-900">{o.number}</span>
                  <OrderStatusPill status={o.status} />
                </div>
                <p className="mt-2 text-lg font-bold">{fmtMoney(o.total, o.currency)}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Créée le {fmtDate(o.createdAt)}
                  {o.quote ? ` · devis ${o.quote.number}` : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
