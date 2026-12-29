'use client'

/** /gestion/messages — conversations clients (tous comptes) : répondre en temps réel. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { MessageSquare } from 'lucide-react'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { api, fmtDateTime } from '@/lib/hpp-client'

interface StaffThread {
  id: string
  subject: string | null
  lastMessageAt: string
  unreadByStaff: number
  client: { id: string; name: string }
  messages: { body: string; senderRole: string; createdAt: string }[]
}

export default function GestionMessages() {
  const [items, setItems] = useState<StaffThread[] | null>(null)

  const load = useCallback(() => {
    api<{ items: StaffThread[] }>('/api/gestion/messages')
      .then((d) => setItems(d.items))
      .catch(() => setItems([]))
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Messages clients</h1>
      {items === null ? (
        <SkeletonList rows={4} />
      ) : items.length === 0 ? (
        <EmptyState icon={MessageSquare} title="Aucune conversation" description="Les messages clients apparaîtront ici." />
      ) : (
        <ul className="space-y-3">
          {items.map((t) => (
            <li key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-hpp-thread-unread={t.unreadByStaff}>
              <Link href={`/gestion/messages/${t.id}`} className="block">
                <div className="flex items-center justify-between">
                  <span className="truncate font-semibold text-slate-900">{t.subject ?? t.client.name}</span>
                  {t.unreadByStaff > 0 && (
                    <span className="rounded-full bg-[#0B5FFF] px-2 py-0.5 text-[10px] font-bold text-white">{t.unreadByStaff}</span>
                  )}
                </div>
                <p className="mt-1 truncate text-sm text-slate-600">
                  {t.messages[0]?.senderRole === 'CLIENT' ? `${t.client.name} : ` : 'HPP : '}
                  {t.messages[0]?.body}
                </p>
                <p className="text-xs text-slate-500">{fmtDateTime(t.lastMessageAt)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
