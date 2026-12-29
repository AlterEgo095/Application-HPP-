/**
 * Tâches / rappels (Phase 2 §3.8) — catégorisation déterministe côté serveur.
 * En retard (dueAt < début du jour courant, PENDING) → Aujourd'hui → À venir → Faites.
 */
import { db } from '@/lib/db'

export type FollowUpBucket = 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'DONE' | 'CANCELLED'

/** Début du jour courant (00:00 local serveur) — ancre de calcul. */
export function startOfToday(now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

/** Fin du jour courant (23:59:59.999 local serveur). */
export function endOfToday(now = new Date()): Date {
  const s = startOfToday(now)
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1)
}

/** Catégorise une tâche pour l'affichage et les compteurs. */
export function categorize(
  task: { dueAt: Date; status: string },
  now = new Date(),
): FollowUpBucket {
  if (task.status === 'DONE') return 'DONE'
  if (task.status === 'CANCELLED') return 'CANCELLED'
  const due = task.dueAt
  if (due < startOfToday(now)) return 'OVERDUE'
  if (due <= endOfToday(now)) return 'TODAY'
  return 'UPCOMING'
}

/** Ordre de tri UI : en retard d'abord, puis aujourd'hui, puis à venir, puis faites. */
const BUCKET_ORDER: Record<FollowUpBucket, number> = {
  OVERDUE: 0,
  TODAY: 1,
  UPCOMING: 2,
  DONE: 3,
  CANCELLED: 4,
}

export function sortFollowUps<T extends { dueAt: Date; status: string }>(tasks: T[], now = new Date()): T[] {
  return [...tasks].sort((a, b) => {
    const ba = BUCKET_ORDER[categorize(a, now)]
    const bb = BUCKET_ORDER[categorize(b, now)]
    if (ba !== bb) return ba - bb
    return a.dueAt.getTime() - b.dueAt.getTime()
  })
}

/** Marque une tâche comme faite. */
export async function completeFollowUp(id: string, userId: string) {
  return db.followUp.update({
    where: { id },
    data: { status: 'DONE', completedAt: new Date(), completedBy: userId },
  })
}

/** Compteur d'un assigné pour le dashboard / portefeuille. */
export async function followUpCounts(assigneeId: string, now = new Date()) {
  const [overdue, today, upcoming] = await Promise.all([
    db.followUp.count({
      where: { assigneeId, status: 'PENDING', dueAt: { lt: startOfToday(now) } },
    }),
    db.followUp.count({
      where: { assigneeId, status: 'PENDING', dueAt: { gte: startOfToday(now), lte: endOfToday(now) } },
    }),
    db.followUp.count({
      where: { assigneeId, status: 'PENDING', dueAt: { gt: endOfToday(now), lte: new Date(now.getTime() + 7 * 86400_000) } },
    }),
  ])
  return { overdue, today, upcoming }
}

/**
 * Phase 6.5 (D18) — push staff sur tâches en retard (cron daily 08:00).
 * Dé-duplication : une seule notification FOLLOWUP_OVERDUE par tâche / 24 h
 * (méta followUpId — évite le spam quotidien). Retourne le nb de notifications créées.
 */
export async function notifyOverdueFollowUps(now = new Date()): Promise<number> {
  const overdue = await db.followUp.findMany({
    where: { status: 'PENDING', dueAt: { lt: startOfToday(now) } },
    select: { id: true, title: true, assigneeId: true, dueAt: true },
  })
  let created = 0
  for (const f of overdue) {
    const since = new Date(now.getTime() - 24 * 3600_000)
    const recent = await db.notification.count({
      where: {
        type: 'FOLLOWUP_OVERDUE',
        userId: f.assigneeId,
        createdAt: { gte: since },
        meta: { contains: f.id },
      },
    })
    if (recent > 0) continue
    const { notifySafe } = await import('@/lib/hpp-notify')
    const days = Math.max(0, Math.floor((now.getTime() - f.dueAt.getTime()) / 86400_000))
    await notifySafe({
      userId: f.assigneeId,
      type: 'FOLLOWUP_OVERDUE',
      title: `Tâche en retard : ${f.title}`,
      body: `En retard de ${days} jour(s) — échéance ${f.dueAt.toISOString().slice(0, 10)}`,
      meta: { followUpId: f.id },
    })
    created++
  }
  return created
}
