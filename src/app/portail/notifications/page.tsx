'use client'

/** /portail/notifications — alertes in-app + marquage lu. */
import { useEffect, useState } from 'react'
import { Bell, CheckCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { cachedFetch, enqueueMutation } from '@/lib/hpp-offline'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'

interface Notif {
  id: string
  title: string
  body: string
  readAt: string | null
  createdAt: string
}

export default function PortailNotifications() {
  const [items, setItems] = useState<Notif[] | null>(null)

  function load() {
    cachedFetch<{ items: Notif[] }>('/api/portail/notifications', undefined, { cacheKey: 'portail-notifications' })
      .then((d) => setItems(d.data.items))
      .catch(() => setItems([]))
  }
  useEffect(load, [])

  async function markAll() {
    // Optimistic + queue offline (D19) : en avion, l'action est rejouée au retour réseau
    setItems((prev) => (prev ?? []).map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })))
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await enqueueMutation('notification-read-all', '/api/portail/notifications', { all: true }, { method: 'PATCH' })
      return
    }
    await api('/api/portail/notifications', { method: 'PATCH', body: JSON.stringify({ all: true }) }).catch(() => undefined)
    load()
  }

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">Notifications</h1>
        {items && items.some((n) => !n.readAt) && (
          <Button variant="outline" size="sm" onClick={markAll} className="rounded-full">
            <CheckCheck className="mr-1 h-4 w-4" /> Tout lire
          </Button>
        )}
      </header>
      {items === null ? (
        <SkeletonList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState icon={Bell} title="Aucune notification" description="Vous serez alerté ici dès qu'un événement concerne vos expéditions." />
      ) : (
        <ul className="space-y-2">
          {items.map((n) => (
            <li
              key={n.id}
              className={`rounded-2xl border p-4 ${n.readAt ? 'border-slate-200 bg-white' : 'border-blue-200 bg-blue-50/60'}`}
            >
              <p className="font-semibold text-slate-900">{n.title}</p>
              <p className="mt-0.5 text-sm text-slate-600">{n.body}</p>
              <p className="mt-1 text-xs text-slate-500">{fmtDateTime(n.createdAt)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
