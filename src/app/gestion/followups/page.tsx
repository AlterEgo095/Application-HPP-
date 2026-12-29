'use client'

/**
 * /gestion/followups — Toutes mes tâches (Phase 2 §3.8).
 * Tabs : En retard / Aujourd'hui / À venir / Faites — swipe, PullToRefresh.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlarmClock, CalendarClock, CheckCircle2, Clock } from 'lucide-react'
import { toast } from 'sonner'
import { api, daysAgo } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { PullToRefresh } from '@/components/hpp/pull-to-refresh'
import { FollowUpCard, type FollowUpData } from '@/components/hpp/followup-card'
import { SwipeableRow } from '@/components/hpp/swipeable-row'

const TABS = [
  { id: 'overdue', label: 'En retard', icon: AlarmClock },
  { id: 'today', label: "Aujourd'hui", icon: CalendarClock },
  { id: 'upcoming7', label: 'À venir', icon: Clock },
  { id: 'done', label: 'Faites', icon: CheckCircle2 },
] as const

export default function FollowUpsPage() {
  const [items, setItems] = useState<{ tab: string; data: FollowUpData[] } | null>(null)
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('overdue')
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(() => {
    api<{ items: FollowUpData[] }>(`/api/gestion/followups?range=${tab}&assignee=me`)
      .then((d) => setItems({ tab, data: d.items }))
      .catch(() => setItems({ tab, data: [] }))
  }, [tab])

  useEffect(() => {
    load()
  }, [load])

  async function refresh() {
    setRefreshing(true)
    try {
      const d = await api<{ items: FollowUpData[] }>(`/api/gestion/followups?range=${tab}&assignee=me`)
      setItems({ tab, data: d.items })
    } catch {
      /* garde l'état */
    }
    setRefreshing(false)
  }

  async function complete(f: FollowUpData) {
    await api(`/api/gestion/followups/${f.id}/complete`, { method: 'PATCH' })
    toast('Tâche marquée faite')
    load()
  }

  async function cancel(f: FollowUpData) {
    await api(`/api/gestion/followups/${f.id}`, { method: 'DELETE' })
    toast('Tâche annulée')
    load()
  }

  return (
    <PullToRefresh onRefresh={refresh}>
      <div className="space-y-3">
        <header>
          <h1 className="text-xl font-bold text-slate-900">Mes tâches</h1>
          <p className="text-xs text-slate-600">Rappels et suivis qui me sont assignés</p>
        </header>

        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                  tab === t.id ? 'bg-[#0B5FFF] text-white' : 'bg-white text-slate-600 shadow-sm'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            )
          })}
        </div>

        {items === null || items.tab !== tab ? (
          <SkeletonList rows={5} />
        ) : items.data.length === 0 ? (
          <EmptyState icon={CheckCircle2} title="Aucune tâche" description="Rien dans cette catégorie — tout est à jour." />
        ) : (
          <ul className="space-y-2.5">
            {items.data.map((f) => (
              <li key={f.id}>
                {tab === 'done' ? (
                  <FollowUpCard t={{ ...f, bucket: 'DONE' }} showClient />
                ) : (
                  <SwipeableRow
                    leftAction={tab !== 'today' ? { label: 'Annuler', icon: <AlarmClock className="h-4 w-4" />, bg: 'bg-red-500 text-white', onAction: () => cancel(f) } : undefined}
                    rightAction={{ label: 'Fait', icon: <CheckCircle2 className="h-4 w-4" />, bg: 'bg-green-600 text-white', onAction: () => complete(f) }}
                  >
                    <FollowUpCard
                      t={{ ...f, bucket: tab === 'overdue' ? 'OVERDUE' : tab === 'today' ? 'TODAY' : 'UPCOMING' }}
                      showClient
                      onToggleDone={() => complete(f)}
                      onCancel={() => cancel(f)}
                    />
                  </SwipeableRow>
                )}
              </li>
            ))}
          </ul>
        )}

        <p className="pb-4 text-center text-[10px] text-slate-400">
          <Link href="/gestion/my-clients" className="underline">← Mon portefeuille</Link>
          {items && items.data.length > 0 && ` · ${items.data.length} tâche(s)`}
        </p>
      </div>
    </PullToRefresh>
  )
}
