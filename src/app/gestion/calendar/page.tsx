'use client'

/**
 * Phase 8H-2 — /gestion/calendar : calendrier in-app (FollowUp + Réunions).
 * CalendarView lazy-loaded (dynamic ssr:false) — contrainte bundle ≤ 250 KB
 * (le composant n'entre jamais dans le bundle initial).
 */
import dynamic from 'next/dynamic'
import { SkeletonList } from '@/components/hpp/empty-state'

const CalendarView = dynamic(() => import('@/components/hpp/calendar/calendar-view'), {
  ssr: false,
  loading: () => (
    <div className="pt-2">
      <SkeletonList rows={4} />
    </div>
  ),
})

export default function GestionCalendarPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Calendrier</h1>
      <CalendarView />
    </div>
  )
}
