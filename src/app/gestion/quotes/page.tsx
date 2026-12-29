'use client'

/**
 * /gestion/quotes — liste devis staff (Phase 3 §3.1) : recherche, filtres, tri,
 * infinite scroll, multi-select + actions en masse, export CSV, création rapide.
 */
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Search, SlidersHorizontal, FileText, X } from 'lucide-react'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { EmptyState } from '@/components/hpp/empty-state'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { QuoteRow, type QuoteRowData } from '@/components/hpp/commerce/quote-row'
import { QuoteStatusPill } from '@/components/hpp/commerce/quote-status-pill'
import { useCommerceList, type CommerceListFilters } from '@/components/hpp/commerce/use-commerce-list'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'

interface QuoteItem extends QuoteRowData {
  clientEmail?: string | null
}

const STATUS_OPTIONS = ['ALL', 'DRAFT', 'SENT', 'ACCEPTED', 'REFUSED', 'EXPIRED', 'CANCELLED'] as const
const SORT_OPTIONS = [
  { value: 'createdAt', label: 'Création' },
  { value: 'sentAt', label: 'Envoi' },
  { value: 'total', label: 'Montant' },
  { value: 'status', label: 'Statut' },
  { value: 'expiresAt', label: 'Échéance' },
] as const

export default function QuotesPage() {
  const router = useRouter()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const list = useCommerceList<QuoteItem>('/api/gestion/quotes')

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else if (next.size < 50) next.add(id)
      return next
    })
  }

  async function bulkSend() {
    try {
      const res = await api<{ results: { id: string; ok: boolean; error?: string }[] }>('/api/gestion/quotes/bulk/send', {
        method: 'POST',
        body: JSON.stringify({ ids: [...selected] }),
      })
      const okCount = res.results.filter((r) => r.ok).length
      toast.success(`${okCount}/${res.results.length} devis envoyés`)
      setSelected(new Set())
      list.refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    }
  }

  async function bulkCancel() {
    const reason = window.prompt('Motif d\u2019annulation (obligatoire) :')
    if (!reason || reason.trim().length < 3) return
    try {
      const res = await api<{ results: { id: string; ok: boolean; error?: string }[] }>('/api/gestion/quotes/bulk/cancel', {
        method: 'POST',
        body: JSON.stringify({ ids: [...selected], reason }),
      })
      const okCount = res.results.filter((r) => r.ok).length
      toast.success(`${okCount}/${res.results.length} devis annulés`)
      setSelected(new Set())
      list.refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    }
  }

  function exportCsv() {
    const q = new URLSearchParams()
    if (list.filters.status && list.filters.status !== 'ALL') q.set('status', list.filters.status)
    if (list.filters.currency) q.set('currency', list.filters.currency)
    window.open(`/api/gestion/quotes/export${q.size ? `?${q}` : ''}`, '_blank')
  }

  const filtersActive = useMemo(
    () => Object.values(list.filters).some((v) => v !== undefined && v !== '' && v !== 'ALL'),
    [list.filters],
  )

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <AppHeader title="Devis" backHref="/gestion/more" />
      {/* Recherche + actions */}
      <div className="mx-auto w-full max-w-lg px-4 pt-3 lg:max-w-4xl">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={list.search}
              onChange={(e) => list.setSearch(e.target.value)}
              placeholder="Référence, client, email…"
              aria-label="Rechercher un devis"
              data-hpp-quotes-search
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-navy-500 focus:outline-none"
            />
          </div>
          <button
            onClick={() => setSheetOpen(true)}
            aria-label="Filtres et tri"
            className={`rounded-xl border p-2.5 transition-colors ${filtersActive ? 'border-navy-500 bg-navy-500/10 text-navy-500' : 'border-slate-200 bg-white text-slate-600'}`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500" data-hpp-quotes-total>
          {list.total} devis
        </p>
      </div>

      {/* Liste */}
      <main className="mx-auto w-full max-w-lg px-4 pt-3 lg:max-w-4xl" data-hpp-quotes-list>
        {list.loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-200/70" />
            ))}
          </div>
        ) : list.error ? (
          <EmptyState icon={FileText} title="Erreur de chargement" description={list.error} />
        ) : list.items.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="Aucun devis"
            description={list.searchDebounced || filtersActive ? 'Aucun résultat pour ces critères' : 'Créez votre premier devis'}
            ctaHref="/gestion/quotes/new"
            ctaLabel="Créer un devis"
          />
        ) : (
          <ul className="space-y-2">
            {list.items.map((q) => (
              <li key={q.id} className="flex items-start gap-2">
                {selected.size > 0 && (
                  <button
                    onClick={() => toggleSelect(q.id)}
                    aria-label={selected.has(q.id) ? 'Désélectionner' : 'Sélectionner'}
                    data-hpp-bulk-checkbox
                    className={`mt-6 h-5 w-5 shrink-0 rounded border-2 transition-colors ${selected.has(q.id) ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-300 bg-white'}`}
                  >
                    {selected.has(q.id) ? '✓' : ''}
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <QuoteRow
                    quote={q}
                    onOpen={() => router.push(`/gestion/quotes/${q.id}`)}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
        {list.hasMore && (
          <div className="mt-3 flex justify-center">
            <Button variant="outline" onClick={list.loadMore} disabled={list.loadingMore}>
              {list.loadingMore ? 'Chargement…' : 'Charger plus'}
            </Button>
          </div>
        )}
      </main>

      {/* Barre actions en masse */}
      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-16 z-40 mx-auto max-w-lg px-4" data-hpp-bulk-bar>
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-lg">
            <span className="text-sm font-medium">{selected.size} sélectionné(s)</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={exportCsv}>CSV</Button>
              <Button size="sm" variant="outline" onClick={bulkCancel}>Annuler</Button>
              <Button size="sm" onClick={bulkSend} className="bg-navy-500 text-white">Envoyer</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} aria-label="Fermer la sélection">
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* FAB création */}
      <Link
        href="/gestion/quotes/new"
        aria-label="Créer un devis"
        className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-navy-500 text-white shadow-lg active:scale-95 transition-transform"
      >
        <Plus className="h-6 w-6" />
      </Link>

      {/* Filtres */}
      <BottomSheet open={sheetOpen} onOpenChange={setSheetOpen} title="Filtres & tri">
        <div className="space-y-5 px-1 pb-4">
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">Statut</p>
            <div className="flex flex-wrap gap-2">
              {STATUS_OPTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => list.setFilters({ status: s })}
                  className={`rounded-full border px-3 py-1.5 text-sm ${((list.filters.status ?? 'ALL') === s) ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {s === 'ALL' ? 'Tous' : <QuoteStatusPill status={s} />}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">Devise</p>
            <div className="flex gap-2">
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
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">Période</p>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Tout', days: undefined },
                { label: '7 j', days: 7 },
                { label: '30 j', days: 30 },
                { label: '90 j', days: 90 },
              ].map((p) => {
                const active = p.days === undefined ? !list.filters.dateFrom : list.filters.dateFrom === new Date(Date.now() - p.days! * 86400000).toISOString().slice(0, 10)
                return (
                  <button
                    key={p.label}
                    onClick={() =>
                      list.setFilters({ dateFrom: p.days === undefined ? undefined : new Date(Date.now() - p.days * 86400000).toISOString().slice(0, 10) })
                    }
                    className={`rounded-full border px-4 py-1.5 text-sm ${active ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                  >
                    {p.label}
                  </button>
                )
              })}
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">Tri</p>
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
          </div>
          <Button
            className="w-full"
            variant="outline"
            onClick={() => {
              list.resetFilters()
              setSheetOpen(false)
            }}
          >
            Réinitialiser les filtres
          </Button>
        </div>
      </BottomSheet>
    </div>
  )
}
