'use client'

/** /portail/claims — mes réclamations : liste + création (Phase 5). */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ShieldQuestion, Plus } from 'lucide-react'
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
  shipment?: { number: string } | null
}

const TYPE_LABELS: Record<string, string> = {
  DAMAGE: 'Dommage',
  DELAY: 'Retard',
  LOST: 'Perte',
  WRONG_ITEM: 'Mauvais article',
  BILLING: 'Facturation',
  OTHER: 'Autre',
}

export default function PortailClaims() {
  const [items, setItems] = useState<ClaimRow[] | null>(null)

  const load = useCallback(() => {
    api<{ items: ClaimRow[] }>('/api/portail/claims')
      .then((d) => setItems(d.items))
      .catch(() => setItems([]))
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">Réclamations</h1>
        <Link
          href="/portail/claims/new"
          className="flex items-center gap-1.5 rounded-full bg-[#0B5FFF] px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> Nouvelle
        </Link>
      </div>

      {items === null ? (
        <SkeletonList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShieldQuestion}
          title="Aucune réclamation"
          description="Un problème sur un colis ou une facture ? Ouvrez une réclamation, notre équipe vous répond dans la conversation."
        />
      ) : (
        <ul className="space-y-3">
          {items.map((c) => (
            <li key={c.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-hpp-claim-ref={c.reference}>
              <Link href={`/portail/claims/${c.id}`} className="block">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold">{c.reference}</span>
                  <StatusPill status={c.status} />
                </div>
                <p className="mt-1 truncate text-sm text-slate-700">{c.subject}</p>
                <p className="text-xs text-slate-500">
                  {TYPE_LABELS[c.type] ?? c.type} · {fmtDate(c.createdAt)}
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
