'use client'

/** /portail/shipments — liste des expéditions du client (scoped) + cache offline D19. */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Package, ArrowRight, PlusCircle } from 'lucide-react'
import { cachedFetch } from '@/lib/hpp-offline'
import { fmtDateTime } from '@/lib/hpp-client'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { StatusPill } from '@/components/hpp/status-pill'

interface ShipmentRow {
  id: string
  number: string
  trackingId: string
  origin: string
  destination: string
  status: string
  updatedAt: string
  events: { status: string; createdAt: string }[]
}

export default function PortailShipments() {
  const [items, setItems] = useState<ShipmentRow[] | null>(null)
  const [noCache, setNoCache] = useState(false)

  useEffect(() => {
    cachedFetch<{ items: ShipmentRow[] }>('/api/portail/shipments', undefined, { cacheKey: 'portail-shipments-list' })
      .then((d) => setItems(d.data.items))
      .catch(() => {
        setNoCache(true)
        setItems([])
      })
  }, [])

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">Mes expéditions</h1>
        <a
          href="/contact"
          className="inline-flex items-center gap-1 rounded-full bg-[#0B5FFF] px-3 py-1.5 text-sm font-semibold text-white"
        >
          <PlusCircle className="h-4 w-4" /> Nouvelle demande
        </a>
      </header>

      {items === null ? (
        <SkeletonList rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Package}
          title="Aucune expédition"
          description="Vos expéditions apparaîtront ici dès leur enregistrement par l'équipe HPP."
          ctaHref="/contact"
          ctaLabel="Demander un devis"
        />
      ) : (
        <ul className="space-y-3">
          {items.map((s) => (
            <li key={s.id}>
              <Link
                href={`/portail/shipments/${s.trackingId}`}
                className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm active:scale-[0.98] transition-transform"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold text-slate-900">{s.number}</span>
                  <StatusPill status={s.status} />
                </div>
                <p className="mt-1.5 flex items-center gap-1 text-sm text-slate-600">
                  {s.origin} <ArrowRight className="h-3 w-3" aria-hidden /> {s.destination}
                </p>
                <p className="mt-1 text-xs text-slate-500">Mis à jour {fmtDateTime(s.updatedAt)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
