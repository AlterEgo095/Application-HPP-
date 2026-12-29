'use client'

/** /gestion/shipments — liste colis : recherche, filtres statut, pagination, export CSV (Phase 4). */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Package, ArrowRight, Plus, Download } from 'lucide-react'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { cachedFetch } from '@/lib/hpp-offline'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { StatusPill } from '@/components/hpp/status-pill'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface ShipmentRow {
  id: string
  number: string
  trackingId: string
  origin: string
  destination: string
  status: string
  updatedAt: string
  client: { name: string }
  events: { status: string; createdAt: string }[]
  _count?: { documents: number }
}

const STATUS_FILTERS = [
  { value: 'ALL', label: 'Tous' },
  { value: 'COLLECTED', label: 'Collectés' },
  { value: 'IN_TRANSIT', label: 'En transit' },
  { value: 'CUSTOMS', label: 'Douane' },
  { value: 'DELIVERED', label: 'Livrés' },
  { value: 'CANCELLED', label: 'Annulés' },
]

export default function GestionShipments() {
  const [items, setItems] = useState<ShipmentRow[] | null>(null)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('ALL')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const limit = 20

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit), status })
    if (q.trim()) params.set('q', q.trim())
    try {
      // cache offline D19 : la 1re page de la vue courante est rejouable hors ligne
      const key = `gestion-shipments-${status}-${page}`
      const d = await cachedFetch<{ items: ShipmentRow[]; total: number }>(`/api/gestion/shipments?${params}`, undefined, { cacheKey: key })
      setItems(d.data.items)
      setTotal(d.data.total)
    } catch {
      setItems([])
    }
  }, [page, q, status])

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 300 : 0)
    return () => clearTimeout(t)
  }, [load, q])

  const pages = Math.ceil(total / limit)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">Colis</h1>
        <div className="flex gap-2">
          <a
            href={`/api/gestion/shipments/export?status=${status}`}
            className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            aria-label="Exporter en CSV"
          >
            <Download className="h-3.5 w-3.5" aria-hidden /> CSV
          </a>
          <Link href="/gestion/scan" className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
            Scanner
          </Link>
          <Link href="/gestion/shipments/new" className="rounded-full bg-[#0B5FFF] px-3 py-1.5 text-xs font-semibold text-white">
            Nouveau
          </Link>
        </div>
      </div>

      <Input
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setPage(1)
        }}
        placeholder="Rechercher : EXP-…, TRK-…, client, ville…"
        aria-label="Recherche expéditions"
      />

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filtre par statut">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            role="tab"
            aria-selected={status === f.value}
            onClick={() => {
              setStatus(f.value)
              setPage(1)
            }}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${
              status === f.value ? 'bg-[#0B5FFF] text-white' : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {items === null ? (
        <SkeletonList rows={4} />
      ) : items.length === 0 ? (
        <EmptyState icon={Package} title="Aucune expédition" description="Créez votre première expédition avec le bouton Nouveau." />
      ) : (
        <ul className="space-y-3">
          {items.map((s) => (
            <li key={s.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-hpp-shipment-number={s.number}>
              <Link href={`/gestion/shipments/${s.id}`} className="block">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold">{s.number}</span>
                  <StatusPill status={s.status} />
                </div>
                <p className="mt-1 flex items-center gap-1 text-sm text-slate-600">
                  {s.origin} <ArrowRight className="h-3 w-3" aria-hidden /> {s.destination}
                </p>
                <p className="text-xs text-slate-500">
                  Client : {s.client.name}
                  {s._count?.documents ? ` · ${s._count.documents} document(s)` : ''}
                </p>
                <p className="text-xs text-slate-500">{fmtDateTime(s.updatedAt)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Précédent
          </Button>
          <span className="text-xs text-slate-500">
            Page {page} / {pages} — {total} colis
          </span>
          <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Suivant
          </Button>
        </div>
      )}

      {/* CTA mobile flottant */}
      <Link
        href="/gestion/shipments/new"
        className="fixed bottom-20 right-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#0B5FFF] text-white shadow-lg sm:hidden"
        aria-label="Nouvelle expédition"
      >
        <Plus className="h-6 w-6" aria-hidden />
      </Link>
    </div>
  )
}
