'use client'

/**
 * Phase 8H-2 — Ligne d'événement calendrier.
 * Icône type (ClipboardList FollowUp / CalendarDays Meeting) · badges
 * « En retard » / « Terminé » · lien vers fiche (client ou messages).
 * Aucune PII : clientId uniquement.
 */
import Link from 'next/link'
import { CalendarDays, ChevronRight, ClipboardList, Clock } from 'lucide-react'
import type { CalendarEvent } from '@/lib/hpp-calendar'

const TYPE_META = {
  FOLLOWUP: { icon: ClipboardList, label: 'Tâche', ring: 'ring-amber-200 bg-amber-50 text-amber-700' },
  MEETING: { icon: CalendarDays, label: 'Réunion', ring: 'ring-emerald-200 bg-emerald-50 text-emerald-700' },
} as const

export function CalendarEventRow({ event, isToday }: { event: CalendarEvent; isToday?: boolean }) {
  const meta = TYPE_META[event.type]
  const Icon = meta.icon
  return (
    <Link
      href={event.link}
      data-testid="calendar-event"
      data-hpp-type={event.type}
      data-hpp-overdue={event.overdue ? '1' : undefined}
      className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200 transition-transform active:scale-[0.99] hover:ring-[#0B5FFF]"
      aria-label={`${meta.label} : ${event.title}${event.time ? ` à ${event.time}` : ''}`}
    >
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${meta.ring}`}>
        <Icon className="h-5 w-5" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-semibold ${event.done ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
          {event.title}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
            {meta.label}
          </span>
          {event.time && (
            <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-500">
              <Clock className="h-3 w-3" aria-hidden />
              {event.time}
            </span>
          )}
          {event.overdue && (
            <span data-testid="badge-overdue" className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
              En retard
            </span>
          )}
          {event.done && (
            <span data-testid="badge-done" className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-700">
              Terminé
            </span>
          )}
          {isToday && !event.overdue && !event.done && (
            <span className="rounded-full bg-[#0B5FFF]/10 px-2 py-0.5 text-[10px] font-bold text-[#0B5FFF]">
              Aujourd'hui
            </span>
          )}
        </div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" aria-hidden />
    </Link>
  )
}
