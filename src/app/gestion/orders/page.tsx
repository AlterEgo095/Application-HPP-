'use client'

/** /gestion/orders — liste commandes staff (Phase 3 §3.5). */
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Search, SlidersHorizontal, ShoppingCart, X } from 'lucide-react'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { EmptyState } from '@/components/hpp/empty-state'
import { OrderRow, type OrderRowData } from '@/components/hpp/commerce/order-row'
import { useCommerceList, type CommerceListFilters } from '@/components/hpp/commerce/use-commerce-list'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'

type OrderItem = OrderRowData

const STATUS_OPTIONS = ['ALL', 'PENDING', 'CONFIRMED', 'IN_PROGRESS', 'DELIVERED', 'CANCELLED'] as const
const SORT_OPTIONS = [
  { value: 'createdAt', label: 'Création' },
  { value: 'status', label: 'Statut' },
  { value: 'total', label: 'Montant' },
] as const

export default function OrdersPage() {
  const router = useRouter()
  const [sheetOpen, setSheetOpen] = useState(false)
  const list = useCommerceList<OrderItem>('/api/gestion/orders')

  const filtersActive = useMemo(
    () => Object.values(list.filters).some((v) => v !== undefined && v !== '' && v !== 'ALL'),
    [list.filters],
  )

  async function exportCsv() {
    const q = new URLSearchParams()
    if (list.filters.status && list.filters.status !== 'ALL') q.set('status', list.filters.status)
    if (list.filters.currency) q.set('currency', list.filters.currency)
    window.open(`/api/gestion/orders/export${q.size ? `?${q}` : ''}`, '_blank')
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <AppHeader title="Commandes" backHref="/gestion/more" />
      <div className="mx-auto w-full max-w-lg px-4 pt-3 lg:max-w-4xl">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={list.search}
              onChange={(e) => list.setSearch(e.target.value)}
              placeholder="Référence, client…"
              aria-label="Rechercher une commande"
              data-hpp-orders-search
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-navy-500 focus:outline-none"
            />
          </div>
          <button
            onClick={() => setSheetOpen(true)}
            aria-label="Filtres"
            className={`rounded-xl border p-2.5 ${filtersActive ? 'border-navy-500 bg-navy-500/10 text-navy-500' : 'border-slate-200 bg-white text-slate-600'}`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500" data-hpp-orders-total>{list.total} commandes</p>
      </div>

      <main className="mx-auto w-full max-w-lg px-4 pt-3 lg:max-w-4xl" data-hpp-orders-list>
        {list.loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-200/70" />)}
          </div>
        ) : list.error ? (
          <EmptyState icon={ShoppingCart} title="Erreur de chargement" description={list.error} />
        ) : list.items.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="Aucune commande" description="Créez une commande ou convertissez un devis accepté" ctaHref="/gestion/orders/new" ctaLabel="Créer une commande" />
        ) : (
          <ul className="space-y-2">
            {list.items.map((o) => (
              <li key={o.id}>
                <OrderRow order={o} onOpen={() => router.push(`/gestion/orders/${o.id}`)} />
              </li>
            ))}
          </ul>
        )}
        {list.hasMore && (
          <div className="mt-3 flex justify-center">
            <Button variant="outline" onClick={list.loadMore} disabled={list.loadingMore}>{list.loadingMore ? 'Chargement…' : 'Charger plus'}</Button>
          </div>
        )}
      </main>

      <Link
        href="/gestion/orders/new"
        aria-label="Créer une commande"
        className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-navy-500 text-white shadow-lg active:scale-95 transition-transform"
      >
        <Plus className="h-6 w-6" />
      </Link>

      {sheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setSheetOpen(false)} role="dialog" aria-label="Filtres commandes">
          <div className="mx-auto w-full max-w-lg rounded-t-3xl bg-white p-5 pb-8" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Filtres & tri</h3>
              <Button variant="ghost" size="sm" onClick={() => setSheetOpen(false)} aria-label="Fermer"><X className="h-4 w-4" /></Button>
            </div>
            <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Statut</p>
            <div className="flex flex-wrap gap-2">
              {STATUS_OPTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => list.setFilters({ status: s })}
                  className={`rounded-full border px-3 py-1.5 text-sm ${((list.filters.status ?? 'ALL') === s) ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {s === 'ALL' ? 'Tous' : s}
                </button>
              ))}
            </div>
            <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Source</p>
            <div className="flex flex-wrap gap-2">
              {['ALL', 'quote', 'manual'].map((s) => (
                <button
                  key={s}
                  onClick={() => list.setFilters({ source: s })}
                  className={`rounded-full border px-3 py-1.5 text-sm ${((list.filters.source ?? 'ALL') === s) ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {s === 'ALL' ? 'Toutes' : s === 'quote' ? 'Depuis devis' : 'Manuelle'}
                </button>
              ))}
            </div>
            <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Devise</p>
            <div className="flex flex-wrap gap-2">
              {['ALL', 'USD', 'CDF'].map((c) => (
                <button
                  key={c}
                  onClick={() => list.setFilters({ currency: c })}
                  className={`rounded-full border px-4 py-1.5 text-sm ${((list.filters.currency ?? 'ALL') === c) ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {c === 'ALL' ? 'Toutes' : c}
                </button>
              ))}
            </div>
            <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Tri</p>
            <div className="flex flex-wrap gap-2">
              {SORT_OPTIONS.map((s) => (
                <button
                  key={s.value}
                  onClick={() => list.setFilters({ sort: s.value })}
                  className={`rounded-full border px-3 py-1.5 text-sm ${((list.filters.sort ?? 'createdAt') === s.value) ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={exportCsv}>Exporter CSV</Button>
              <Button variant="outline" className="flex-1" onClick={() => { list.resetFilters(); setSheetOpen(false) }}>Réinitialiser</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
