/**
 * Phase 7.8 — complément coverage hpp-followup :
 * notifyOverdueFollowUps (cron 08:00) — création + dé-duplication 24 h,
 * sortFollowUps tie-break (même bucket → dueAt asc), completeFollowUp, followUpCounts.
 * DB test-custom.db dédiée.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  categorize,
  completeFollowUp,
  endOfToday,
  followUpCounts,
  notifyOverdueFollowUps,
  sortFollowUps,
  startOfToday,
} from '@/lib/hpp-followup'

let staffId = ''
let staff2Id = ''
let clientId = ''

const DAY = 86400_000

beforeAll(async () => {
  await cleanupDb()
  const sfx = Date.now().toString(36)
  const s1 = await db.user.create({ data: { email: `fu-a-${sfx}@test.hpp`, passwordHash: 'x', name: 'FU Staff A', role: 'COMMERCIAL' } })
  staffId = s1.id
  const s2 = await db.user.create({ data: { email: `fu-b-${sfx}@test.hpp`, passwordHash: 'x', name: 'FU Staff B', role: 'COMMERCIAL' } })
  staff2Id = s2.id
  const c = await db.client.create({ data: { name: `FU Client ${sfx}`, status: 'ACTIVE' } })
  clientId = c.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

async function mkFollowUp(opts: { title: string; dueAt: Date; assigneeId?: string; status?: string }) {
  return db.followUp.create({
    data: {
      clientId,
      assigneeId: opts.assigneeId ?? staffId,
      title: opts.title,
      dueAt: opts.dueAt,
      status: opts.status ?? 'PENDING',
      createdBy: staffId,
    },
  })
}

describe('bornes de jour (Phase 7.8)', () => {
  it('startOfToday / endOfToday encadrent le jour courant', () => {
    const now = new Date(2026, 2, 15, 14, 30) // 15 mars 2026 14:30
    const s = startOfToday(now)
    const e = endOfToday(now)
    expect(s.getFullYear()).toBe(2026)
    expect(s.getMonth()).toBe(2)
    expect(s.getDate()).toBe(15)
    expect(s.getHours()).toBe(0)
    expect(e.getHours()).toBe(0)
    expect(e.getDate()).toBe(16)
    expect(e.getTime()).toBe(s.getTime() + 86400_000)
  })

  it('categorize : DONE/CANCELLED prioritaires, sinon OVERDUE/TODAY/UPCOMING', () => {
    const now = new Date(2026, 2, 15, 12, 0)
    expect(categorize({ dueAt: new Date(2026, 1, 1), status: 'DONE' }, now)).toBe('DONE')
    expect(categorize({ dueAt: new Date(2026, 1, 1), status: 'CANCELLED' }, now)).toBe('CANCELLED')
    expect(categorize({ dueAt: new Date(2026, 2, 14), status: 'PENDING' }, now)).toBe('OVERDUE')
    expect(categorize({ dueAt: new Date(2026, 2, 15, 8, 0), status: 'PENDING' }, now)).toBe('TODAY')
    expect(categorize({ dueAt: new Date(2026, 2, 15, 23, 59), status: 'PENDING' }, now)).toBe('TODAY')
    // borne exacte : endOfToday = minuit du lendemain → dueAt strictement après
    expect(categorize({ dueAt: new Date(2026, 2, 16, 0, 0, 1), status: 'PENDING' }, now)).toBe('UPCOMING')
    expect(categorize({ dueAt: new Date(2026, 2, 20), status: 'PENDING' }, now)).toBe('UPCOMING')
  })
})

describe('sortFollowUps — ordre buckets + tie-break dueAt (Phase 7.8)', () => {
  it('OVERDUE < TODAY < UPCOMING < DONE < CANCELLED, et dueAt asc dans un même bucket', () => {
    const now = new Date(2026, 2, 15, 12, 0)
    const tasks = [
      { id: 'upcoming', dueAt: new Date(2026, 2, 20), status: 'PENDING' },
      { id: 'done', dueAt: new Date(2026, 1, 1), status: 'DONE' },
      { id: 'overdue-2', dueAt: new Date(2026, 2, 10), status: 'PENDING' },
      { id: 'overdue-1', dueAt: new Date(2026, 2, 8), status: 'PENDING' },
      { id: 'today-2', dueAt: new Date(2026, 2, 15, 18, 0), status: 'PENDING' },
      { id: 'today-1', dueAt: new Date(2026, 2, 15, 9, 0), status: 'PENDING' },
      { id: 'cancelled', dueAt: new Date(2026, 0, 1), status: 'CANCELLED' },
    ]
    const sorted = sortFollowUps(tasks, now)
    expect(sorted.map((t) => t.id)).toEqual(['overdue-1', 'overdue-2', 'today-1', 'today-2', 'upcoming', 'done', 'cancelled'])
  })

  it('ne mute pas le tableau d’origine', () => {
    const now = new Date(2026, 2, 15, 12, 0)
    const tasks = [
      { id: 'a', dueAt: new Date(2026, 2, 20), status: 'PENDING' },
      { id: 'b', dueAt: new Date(2026, 2, 10), status: 'PENDING' },
    ]
    sortFollowUps(tasks, now)
    expect(tasks.map((t) => t.id)).toEqual(['a', 'b'])
  })
})

describe('completeFollowUp + followUpCounts (Phase 7.8)', () => {
  it('complete : status DONE + completedAt/By posés ; compteurs par assigné', async () => {
    const past = new Date(Date.now() - 2 * DAY)
    const today = new Date()
    const future = new Date(Date.now() + 3 * DAY)
    const f1 = await mkFollowUp({ title: 'Relancer devis', dueAt: past })
    const f2 = await mkFollowUp({ title: 'Appeler client', dueAt: today })
    await mkFollowUp({ title: 'Préparer dossier', dueAt: future, assigneeId: staff2Id })

    const done = await completeFollowUp(f1.id, staffId)
    expect(done.status).toBe('DONE')
    expect(done.completedAt).not.toBeNull()
    expect(done.completedBy).toBe(staffId)

    const counts = await followUpCounts(staffId)
    expect(counts.overdue).toBe(0) // f1 terminée
    expect(counts.today).toBeGreaterThanOrEqual(1) // f2 aujourd'hui (± autres fichiers)
    const counts2 = await followUpCounts(staff2Id)
    expect(counts2.overdue).toBe(0)
    expect(counts2.upcoming).toBeGreaterThanOrEqual(1)
  })
})

describe('notifyOverdueFollowUps — cron 08:00 (Phase 7.8)', () => {
  it('crée 1 notification FOLLOWUP_OVERDUE par tâche en retard (staff ciblé), ignore DONE', async () => {
    const now = new Date()
    const overdue1 = await mkFollowUp({ title: 'Relance urgente 1', dueAt: new Date(now.getTime() - 3 * DAY) })
    const overdue2 = await mkFollowUp({ title: 'Relance urgente 2', dueAt: new Date(now.getTime() - 1 * DAY), assigneeId: staff2Id })
    await mkFollowUp({ title: 'Terminée en retard', dueAt: new Date(now.getTime() - 5 * DAY), status: 'DONE' })

    const created = await notifyOverdueFollowUps(now)
    expect(created).toBeGreaterThanOrEqual(2)

    for (const [f, uid] of [
      [overdue1, staffId],
      [overdue2, staff2Id],
    ] as const) {
      const notif = await db.notification.findFirst({
        where: { type: 'FOLLOWUP_OVERDUE', userId: uid, meta: { contains: f.id } },
      })
      expect(notif).not.toBeNull()
      expect(notif!.title).toContain(f.title)
      expect(notif!.meta).toContain(f.id)
    }
  })

  it('dé-duplication 24 h : 2e exécution immédiate → 0 notification créée (auto-contenu)', async () => {
    const now = new Date()
    const f = await mkFollowUp({ title: 'Déduplication test', dueAt: new Date(now.getTime() - 2 * DAY) })
    const first = await notifyOverdueFollowUps(now)
    expect(first).toBeGreaterThanOrEqual(1)
    const totalAfterFirst = await db.notification.count({ where: { type: 'FOLLOWUP_OVERDUE', meta: { contains: f.id } } })
    expect(totalAfterFirst).toBe(1)

    const second = await notifyOverdueFollowUps(now)
    expect(second).toBe(0)
    const totalAfterSecond = await db.notification.count({ where: { type: 'FOLLOWUP_OVERDUE', meta: { contains: f.id } } })
    expect(totalAfterSecond).toBe(1) // pas de spam
  })
})
