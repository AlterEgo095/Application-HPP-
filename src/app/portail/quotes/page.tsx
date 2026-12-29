'use client'

/** /portail/quotes — devis du client (jamais DRAFT) : liste + accès détail (Phase 3). */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { FileText } from 'lucide-react'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { cachedFetch } from '@/lib/hpp-offline'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { QuoteStatusPill } from '@/components/hpp/commerce/quote-status-pill'

interface QuoteRow {
  id: string
  number: string
  status: string
  currency: string
  total: number
  expiresAt?: string | null
  sentAt?: string | null
  createdAt: string
}

export default function PortailQuotes() {
  const [items, setItems] = useState<QuoteRow[] | null>(null)

  useEffect(() => {
    cachedFetch<{ items: QuoteRow[] }>('/api/portail/quotes', undefined, { cacheKey: 'portail-quotes' })
      .then((d) => setItems(d.data.items))
      .catch(() => setItems([]))
  }, [])

  return (
    <div className="space-y-4" data-hpp-portail-quotes-list>
      <h1 className="text-xl font-bold text-slate-900">Mes devis</h1>
      {items === null ? (
        <SkeletonList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Aucun devis"
          description="Les devis établis par HPP apparaîtront ici, avec possibilité d'accepter ou de refuser."
          ctaHref="/contact"
          ctaLabel="Demander un devis"
        />
      ) : (
        <ul className="space-y-3">
          {items.map((q) => (
            <li key={q.id} data-hpp-portail-quote-row>
              <Link href={`/portail/quotes/${q.id}`} className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm active:bg-slate-50">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold text-slate-900">{q.number}</span>
                  <QuoteStatusPill status={q.status} />
                </div>
                <p className="mt-2 text-lg font-bold text-slate-900">{fmtMoney(q.total, q.currency)}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Créé le {fmtDate(q.createdAt)}
                  {q.expiresAt ? ` · valable jusqu'au ${fmtDate(q.expiresAt)}` : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
