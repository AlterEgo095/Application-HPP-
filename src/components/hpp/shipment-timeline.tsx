'use client'

/**
 * ShipmentTimeline (Phase 4) — timeline verticale des événements, tri DESC,
 * groupés par jour. Les événements internes (isPublic=false) sont marqués
 * « Interne » — jamais rendus côté portail (le filtre est fait côté API).
 */
import { MapPin, Lock, PackageCheck, Truck, ScanSearch, Flag, StickyNote, XCircle } from 'lucide-react'
import { fmtDateTime } from '@/lib/hpp-client'

export interface TimelineEvent {
  id: string
  status: string
  note: string | null
  location: string | null
  isPublic: boolean
  createdAt: string
  actor?: { name: string } | null
}

const ICONS: Record<string, typeof Truck> = {
  COLLECTED: PackageCheck,
  IN_TRANSIT: Truck,
  CUSTOMS: ScanSearch,
  DELIVERED: Flag,
  CANCELLED: XCircle,
  NOTE: StickyNote,
}

const DOT_STYLES: Record<string, string> = {
  COLLECTED: 'bg-amber-500',
  IN_TRANSIT: 'bg-[#0B5FFF]',
  CUSTOMS: 'bg-[#FFB020]',
  DELIVERED: 'bg-[#30A46C]',
  CANCELLED: 'bg-red-500',
  NOTE: 'bg-slate-400',
}

const LABELS: Record<string, string> = {
  COLLECTED: 'Collecté',
  IN_TRANSIT: 'En transit',
  CUSTOMS: 'En douane',
  DELIVERED: 'Livré',
  CANCELLED: 'Annulé',
  NOTE: 'Note',
}

export function ShipmentTimeline({ events, showInternal = true }: { events: TimelineEvent[]; showInternal?: boolean }) {
  const list = [...events]
    .filter((e) => showInternal || e.isPublic)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  if (list.length === 0) {
    return <p className="text-sm text-slate-500">Aucun événement pour le moment.</p>
  }

  return (
    <ol className="relative space-y-0" aria-label="Chronologie de l'expédition">
      {list.map((e, i) => {
        const Icon = ICONS[e.status] ?? StickyNote
        const dot = DOT_STYLES[e.status] ?? 'bg-slate-400'
        const last = i === list.length - 1
        return (
          <li key={e.id} className="relative flex gap-3 pb-5" data-hpp-event-status={e.status}>
            {/* ligne verticale */}
            {!last && <span className="absolute left-[15px] top-8 h-[calc(100%-2rem)] w-px bg-slate-200" aria-hidden />}
            <span
              className={`z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${dot} text-white shadow-sm`}
              aria-hidden
            >
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-900">{LABELS[e.status] ?? e.status}</span>
                {!e.isPublic && showInternal && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                    <Lock className="h-2.5 w-2.5" aria-hidden /> Interne
                  </span>
                )}
              </div>
              {e.note && <p className="mt-0.5 text-sm text-slate-700">{e.note}</p>}
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
                <span>{fmtDateTime(e.createdAt)}</span>
                {e.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" aria-hidden /> {e.location}
                  </span>
                )}
                {e.actor?.name && <span>— {e.actor.name}</span>}
              </p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
