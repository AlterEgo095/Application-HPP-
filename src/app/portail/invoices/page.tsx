'use client'

/** /portail/invoices — factures du client (ISSUED + VOID, §3.12). */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Receipt } from 'lucide-react'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { cachedFetch } from '@/lib/hpp-offline'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { InvoiceStatusPill } from '@/components/hpp/commerce/invoice-status-pill'

interface InvoiceRow {
  id: string
  number: string | null
  status: string
  currency: string
  total: number
  amountPaid: number
  dueAt: string | null
  issuedAt: string | null
  voidedAt: string | null
}

export default function PortailInvoices() {
  const [items, setItems] = useState<InvoiceRow[] | null>(null)

  useEffect(() => {
    cachedFetch<{ items: InvoiceRow[] }>('/api/portail/invoices?limit=50', undefined, { cacheKey: 'portail-invoices' })
      .then((d) => setItems(d.data.items))
      .catch(() => setItems([]))
  }, [])

  return (
    <div className="space-y-4" data-hpp-portail-invoices-list>
      <h1 className="text-xl font-bold text-slate-900">Mes factures</h1>
      {items === null ? (
        <SkeletonList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState icon={Receipt} title="Aucune facture" description="Les factures émises par HPP apparaîtront ici avec leur PDF." />
      ) : (
        <ul className="space-y-3">
          {items.map((inv) => (
            <li key={inv.id} data-hpp-portail-invoice-row>
              <Link href={`/portail/invoices/${inv.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm active:bg-slate-50">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold text-slate-900">{inv.number}</span>
                  <InvoiceStatusPill status={inv.status} amountPaid={inv.amountPaid} total={inv.total} dueAt={inv.dueAt} />
                </div>
                <p className="mt-2 text-lg font-bold">{fmtMoney(inv.total, inv.currency)}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {inv.status === 'VOID' ? `Annulée le ${inv.voidedAt ? fmtDate(inv.voidedAt) : ''}` : `Émise le ${inv.issuedAt ? fmtDate(inv.issuedAt) : ''}`}
                  {inv.status !== 'VOID' && inv.dueAt ? ` · échéance ${fmtDate(inv.dueAt)}` : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
