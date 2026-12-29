/**
 * Phase 8H-2 — Calendrier in-app (FollowUp + MassMessage MEETING).
 *
 * Sources d'événements :
 * - FollowUp (dueAt ∈ [from, to], status ≠ CANCELLED) — RBAC scopé :
 *   ADMIN voit tous · COMMERCIAL/OPERATIONS voient uniquement leurs tâches
 *   (assigneeId = userId — même prédicat que /api/gestion/followups scope=me).
 * - MassMessage category=MEETING (meetingAt ∈ [from, to]) — annonces
 *   globales visibles par tout le staff.
 *
 * Invariants :
 * - Range max 90 jours (sinon RANGE_TOO_LARGE — anti-abus navigation).
 * - 0 PII : aucun email/téléphone client dans les événements — uniquement
 *   clientId pour le lien de fiche (§2 8D-3, convention plateforme).
 * - dueAt NOT NULL (schema FollowUp) → pas de groupe « sans date ».
 * - MassMessage sans meetingAt → pas dans le calendrier.
 */
import { db } from '@/lib/db'
import { startOfToday } from '@/lib/hpp-followup'

export interface CalendarEvent {
  id: string
  type: 'FOLLOWUP' | 'MEETING'
  title: string
  /** ISO 8601 (dueAt / meetingAt) */
  date: string
  /** « HH:MM » si l'événement porte une heure, sinon absent (00:00 → journée) */
  time?: string
  clientId?: string
  link: string
  /** FollowUp status=DONE */
  done?: boolean
  /** FollowUp PENDING avec dueAt < début du jour courant */
  overdue?: boolean
}

export type CalendarRangeError = 'RANGE_TOO_LARGE' | 'INVALID_RANGE'

export const CALENDAR_MAX_RANGE_DAYS = 90

/** Valide la fenêtre : dates finies, from ≤ to, span ≤ 90 jours. */
export function validateCalendarRange(from: Date, to: Date): CalendarRangeError | null {
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) return 'INVALID_RANGE'
  if (from.getTime() > to.getTime()) return 'INVALID_RANGE'
  if (to.getTime() - from.getTime() > CALENDAR_MAX_RANGE_DAYS * 86400_000) return 'RANGE_TOO_LARGE'
  return null
}

/** « HH:MM » si une composante horaire existe, sinon undefined (journée pleine). */
function extractTime(d: Date): string | undefined {
  const h = d.getHours()
  const m = d.getMinutes()
  if (h === 0 && m === 0) return undefined
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/**
 * Événements calendrier entre 2 dates — tri par date ASC puis type
 * (FOLLOWUP avant MEETING à date égale).
 */
export async function getCalendarEvents(
  from: Date,
  to: Date,
  userId: string,
  role: string,
  now = new Date(),
): Promise<CalendarEvent[]> {
  const rangeError = validateCalendarRange(from, to)
  if (rangeError === 'RANGE_TOO_LARGE') throw new Error('RANGE_TOO_LARGE')
  if (rangeError) throw new Error('INVALID_RANGE')

  // RBAC : ADMIN global · COMMERCIAL/OPERATIONS scopés sur leurs tâches
  const followUpWhere: Record<string, unknown> = {
    dueAt: { gte: from, lte: to },
    status: { not: 'CANCELLED' },
  }
  if (role !== 'ADMIN') followUpWhere.assigneeId = userId

  const [followUps, meetings] = await Promise.all([
    db.followUp.findMany({
      where: followUpWhere,
      orderBy: { dueAt: 'asc' },
      select: { id: true, title: true, dueAt: true, status: true, clientId: true },
    }),
    db.massMessage.findMany({
      where: { category: 'MEETING', meetingAt: { gte: from, lte: to } },
      orderBy: { meetingAt: 'asc' },
      select: { id: true, title: true, meetingAt: true },
    }),
  ])

  const todayStart = startOfToday(now)
  const events: CalendarEvent[] = [
    ...followUps.map((f) => ({
      id: f.id,
      type: 'FOLLOWUP' as const,
      title: f.title,
      date: f.dueAt.toISOString(),
      time: extractTime(f.dueAt),
      clientId: f.clientId,
      link: `/gestion/clients/${f.clientId}`,
      done: f.status === 'DONE',
      overdue: f.status === 'PENDING' && f.dueAt < todayStart,
    })),
    ...meetings.map((mm) => ({
      id: mm.id,
      type: 'MEETING' as const,
      title: mm.title,
      date: (mm.meetingAt as Date).toISOString(),
      time: extractTime(mm.meetingAt as Date),
      link: '/gestion/messages',
    })),
  ]

  events.sort((a, b) => {
    const d = a.date.localeCompare(b.date)
    if (d !== 0) return d
    return a.type === b.type ? 0 : a.type === 'FOLLOWUP' ? -1 : 1
  })
  return events
}
