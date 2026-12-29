'use client'

/** /portail/messages — conversations avec HPP : threads + création (Phase 5). */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { MessageSquare, Plus } from 'lucide-react'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { cachedFetch } from '@/lib/hpp-offline'

interface ThreadRow {
  id: string
  subject: string | null
  lastMessageAt: string
  unreadByClient: number
  messages: { body: string; senderRole: string; createdAt: string }[]
}

export default function PortailMessages() {
  const [items, setItems] = useState<ThreadRow[] | null>(null)

  const load = useCallback(() => {
    cachedFetch<{ items: ThreadRow[] }>('/api/portail/messages', undefined, { cacheKey: 'portail-messages-list' })
      .then((d) => setItems(d.data.items))
      .catch(() => setItems([]))
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">Messages</h1>
        <Link
          href="/portail/messages/new"
          className="flex items-center gap-1.5 rounded-full bg-[#0B5FFF] px-3 py-1.5 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> Nouveau
        </Link>
      </div>

      {items === null ? (
        <SkeletonList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="Aucune conversation"
          description="Posez une question à notre équipe — réponse en temps réel pendant les heures ouvrées."
        />
      ) : (
        <ul className="space-y-3">
          {items.map((t) => (
            <li key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-hpp-thread-unread={t.unreadByClient}>
              <Link href={`/portail/messages/${t.id}`} className="block">
                <div className="flex items-center justify-between">
                  <span className="truncate font-semibold text-slate-900">{t.subject ?? 'Conversation'}</span>
                  {t.unreadByClient > 0 && (
                    <span className="rounded-full bg-[#0B5FFF] px-2 py-0.5 text-[10px] font-bold text-white">{t.unreadByClient}</span>
                  )}
                </div>
                {t.messages[0] && (
                  <p className="mt-1 truncate text-sm text-slate-600">
                    {t.messages[0].senderRole === 'CLIENT' ? 'Vous : ' : 'HPP : '}
                    {t.messages[0].body}
                  </p>
                )}
                <p className="text-xs text-slate-500">{fmtDateTime(t.lastMessageAt)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
