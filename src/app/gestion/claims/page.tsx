'use client'

/** /gestion/claims — réclamations clients : filtres statut, résolution/rejet (Phase 5). */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ShieldQuestion } from 'lucide-react'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { StatusPill } from '@/components/hpp/status-pill'
import { api, fmtDate } from '@/lib/hpp-client'

interface ClaimRow {
  id: string
  reference: string
  subject: string
  type: string
  status: string
  createdAt: string
  client: { name: string }
  shipment: { number: string } | null
}

const STATUS_FILTERS = ['ALL', 'OPEN', 'IN_REVIEW', 'RESOLVED', 'REJECTED', 'CLOSED']

export default function GestionClaims() {
  const [items, setItems] = useState<ClaimRow[] | null>(null)
  const [status, setStatus] = useState('ALL')

  const load = useCallback(() => {
    const p = new URLSearchParams({ status, limit: '50' })
    api<{ items: ClaimRow[] }>(`/api/gestion/claims?${p}`)
      .then((d) => setItems(d.items))
      .catch(() => setItems([]))
  }, [status])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Réclamations</h1>

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filtre statut">
        {STATUS_FILTERS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={status === s}
            onClick={() => setStatus(s)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${
              status === s ? 'bg-[#0B5FFF] text-white' : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            {s === 'ALL' ? 'Toutes' : s}
          </button>
        ))}
      </div>

      {items === null ? (
        <SkeletonList rows={4} />
      ) : items.length === 0 ? (
        <EmptyState icon={ShieldQuestion} title="Aucune réclamation" description="Les réclamations clients apparaîtront ici." />
      ) : (
        <ul className="space-y-3">
          {items.map((c) => (
            <li key={c.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-hpp-claim-ref={c.reference}>
              <Link href={`/gestion/claims/${c.id}`} className="block">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold">{c.reference}</span>
                  <StatusPill status={c.status} />
                </div>
                <p className="mt-1 truncate text-sm text-slate-700">{c.subject}</p>
                <p className="text-xs text-slate-500">
                  {c.client.name} · {fmtDate(c.createdAt)}
                  {c.shipment ? ` · ${c.shipment.number}` : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
