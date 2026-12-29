'use client'

/**
 * /gestion/messages-bulk — Phase 8C : liste des envois groupés + filtres catégorie.
 * RBAC API : ADMIN + COMMERCIAL (OPERATIONS → 403, page affiche l'état vide).
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Megaphone, Plus } from 'lucide-react'
import { api } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { MassMessageRow, type MassMessageRowItem } from '@/components/hpp/mass-message/mass-message-row'
import { CATEGORY_META } from '@/components/hpp/mass-message/constants'
import type { MassCategory } from '@/lib/hpp-mass-message'

type Filter = 'ALL' | MassCategory

export default function MessagesBulkPage() {
  const [items, setItems] = useState<MassMessageRowItem[] | null>(null)
  const [total, setTotal] = useState(0)
  const [filter, setFilter] = useState<Filter>('ALL')
  const [page, setPage] = useState(1)
  const [denied, setDenied] = useState(false)

  const load = useCallback(async (p: number, f: Filter, append: boolean) => {
    try {
      const qs = new URLSearchParams({ page: String(p) })
      if (f !== 'ALL') qs.set('category', f)
      const d = await api<{ items: MassMessageRowItem[]; total: number }>(`/api/gestion/messages-bulk?${qs.toString()}`)
      setTotal(d.total)
      setItems((prev) => (append && prev ? [...prev, ...d.items] : d.items))
    } catch (e) {
      if (e instanceof Error && e.message.includes('refusé')) setDenied(true)
      setItems((prev) => (append && prev ? prev : []))
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void load(page, filter, page > 1), 0)
    return () => clearTimeout(t)
  }, [filter, page, load])

  function changeFilter(f: Filter) {
    setFilter(f)
    setPage(1)
  }

  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between">
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Megaphone className="h-5 w-5 text-[#0B5FFF]" /> Messages en masse
        </h1>
        <Link
          href="/gestion/messages-bulk/new"
          data-testid="mm-new"
          className="flex items-center gap-1.5 rounded-xl bg-[#0B5FFF] px-3.5 py-2.5 text-sm font-bold text-white"
        >
          <Plus className="h-4 w-4" aria-hidden /> Nouveau
        </Link>
      </header>

      {/* Filtres catégorie */}
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Filtrer par catégorie" data-testid="mm-filters">
        {(['ALL', ...Object.keys(CATEGORY_META)] as Filter[]).map((f) => {
          const active = filter === f
          const meta = f === 'ALL' ? null : CATEGORY_META[f as MassCategory]
          return (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`mm-filter-${f}`}
              onClick={() => changeFilter(f)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ring-1 transition-colors ${
                active ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200'
              }`}
              style={!active && meta ? { color: meta.color, boxShadow: `inset 0 0 0 1px ${meta.color}30` } : undefined}
            >
              {f === 'ALL' ? 'Tous' : meta?.label}
            </button>
          )
        })}
      </div>

      {items === null ? (
        <SkeletonList rows={5} />
      ) : denied || items.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title={denied ? 'Accès non autorisé' : 'Aucun envoi groupé'}
          description={denied ? 'Réservé aux rôles ADMIN et COMMERCIAL.' : 'Créez votre premier message avec le bouton « Nouveau ».'}
        />
      ) : (
        <>
          <p className="text-[10px] text-slate-400" data-testid="mm-total">{total} envoi(s)</p>
          <ul className="space-y-2" data-testid="mm-list">
            {items.map((m) => (
              <MassMessageRow key={m.id} msg={m} />
            ))}
          </ul>
          {items.length < total && (
            <button
              type="button"
              onClick={() => setPage((p) => p + 1)}
              className="w-full rounded-xl border border-slate-300 py-2.5 text-sm font-semibold text-slate-600"
            >
              Charger plus
            </button>
          )}
        </>
      )}
    </div>
  )
}
