'use client'

/** TimelineEvent (Phase 2 §3.2) — élément de timeline unifiée avec icône par kind. */
import { StickyNote, CheckSquare, Inbox, FileText, Package, CreditCard, AlertTriangle, MessageSquare, Tag, History } from 'lucide-react'
import { fmtDate } from '@/lib/hpp-client'
import type { LucideIcon } from 'lucide-react'

export interface TimelineEventData {
  id: string
  kind: string
  icon: string
  title: string
  description?: string
  at: string
}

const KIND_ICONS: Record<string, LucideIcon> = {
  NOTE: StickyNote,
  FOLLOWUP: CheckSquare,
  QUOTE_REQUEST: Inbox,
  QUOTE: FileText,
  ORDER: Package,
  SHIPMENT: Package,
  PAYMENT: CreditCard,
  CLAIM: AlertTriangle,
  MESSAGE: MessageSquare,
  TAG: Tag,
  AUDIT: History,
}

const KIND_COLORS: Record<string, string> = {
  NOTE: 'bg-blue-50 text-blue-700',
  FOLLOWUP: 'bg-amber-50 text-amber-700',
  QUOTE_REQUEST: 'bg-slate-100 text-slate-700',
  QUOTE: 'bg-green-50 text-green-700',
  ORDER: 'bg-green-50 text-green-700',
  SHIPMENT: 'bg-teal-50 text-teal-700',
  PAYMENT: 'bg-green-50 text-green-800',
  CLAIM: 'bg-red-50 text-red-700',
  MESSAGE: 'bg-violet-50 text-violet-700',
  TAG: 'bg-orange-50 text-orange-700',
  AUDIT: 'bg-slate-50 text-slate-500',
}

export function groupByDay(events: TimelineEventData[]): { day: string; events: TimelineEventData[] }[] {
  const map = new Map<string, TimelineEventData[]>()
  for (const e of events) {
    const day = fmtDate(e.at)
    if (!map.has(day)) map.set(day, [])
    map.get(day)!.push(e)
  }
  return [...map.entries()].map(([day, evts]) => ({ day, events: evts }))
}

export function TimelineEvent({ e }: { e: TimelineEventData }) {
  const Icon = KIND_ICONS[e.kind] ?? History
  const color = KIND_COLORS[e.kind] ?? 'bg-slate-100 text-slate-600'
  return (
    <li data-hpp-timeline-event={e.kind} className="relative flex gap-3 pb-4">
      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${color}`}>
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 border-b border-slate-100 pb-3">
        <p className="truncate text-sm font-semibold text-slate-900">{e.title}</p>
        {e.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{e.description}</p>}
        <p className="mt-1 text-[10px] text-slate-400">{new Date(e.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p>
      </div>
    </li>
  )
}

export function TimelineList({ events }: { events: TimelineEventData[] }) {
  const groups = groupByDay(events)
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <div key={g.day}>
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">{g.day}</p>
          <ul>{g.events.map((e) => <TimelineEvent key={e.id} e={e} />)}</ul>
        </div>
      ))}
    </div>
  )
}
