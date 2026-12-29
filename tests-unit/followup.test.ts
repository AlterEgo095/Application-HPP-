/** Tests tâches / rappels (Phase 2 §3.8) — catégorisation et tri. */
import { describe, it, expect } from 'vitest'
import { categorize, sortFollowUps, startOfToday, endOfToday } from '@/lib/hpp-followup'

const NOW = new Date(2026, 5, 15, 10, 0, 0) // 15 juin 2026 10:00 local

describe('hpp-followup — categorize', () => {
  it('dueAt hier → OVERDUE', () => {
    expect(categorize({ dueAt: new Date(2026, 5, 14, 23, 59), status: 'PENDING' }, NOW)).toBe('OVERDUE')
  })
  it('dueAt hier 00:01 → OVERDUE', () => {
    expect(categorize({ dueAt: new Date(2026, 5, 14, 0, 1), status: 'PENDING' }, NOW)).toBe('OVERDUE')
  })
  it('dueAt aujourd\'hui 00:00 → TODAY', () => {
    expect(categorize({ dueAt: startOfToday(NOW), status: 'PENDING' }, NOW)).toBe('TODAY')
  })
  it('dueAt aujourd\'hui 23:59 → TODAY', () => {
    expect(categorize({ dueAt: endOfToday(NOW), status: 'PENDING' }, NOW)).toBe('TODAY')
  })
  it('dueAt demain → UPCOMING', () => {
    expect(categorize({ dueAt: new Date(2026, 5, 16, 9, 0), status: 'PENDING' }, NOW)).toBe('UPCOMING')
  })
  it('dueAt dans 7 jours → UPCOMING', () => {
    expect(categorize({ dueAt: new Date(2026, 5, 22, 9, 0), status: 'PENDING' }, NOW)).toBe('UPCOMING')
  })
  it('status DONE → DONE quelle que soit l\'échéance', () => {
    expect(categorize({ dueAt: new Date(2020, 0, 1), status: 'DONE' }, NOW)).toBe('DONE')
  })
  it('status CANCELLED → CANCELLED', () => {
    expect(categorize({ dueAt: new Date(2020, 0, 1), status: 'CANCELLED' }, NOW)).toBe('CANCELLED')
  })
})

describe('hpp-followup — sortFollowUps', () => {
  it('ordre : overdue < today < upcoming < done', () => {
    const tasks = [
      { id: 'up', dueAt: new Date(2026, 5, 20, 9, 0), status: 'PENDING' },
      { id: 'over', dueAt: new Date(2026, 5, 10, 9, 0), status: 'PENDING' },
      { id: 'done', dueAt: new Date(2026, 5, 1, 9, 0), status: 'DONE' },
      { id: 'today', dueAt: new Date(2026, 5, 15, 18, 0), status: 'PENDING' },
    ]
    const sorted = sortFollowUps(tasks, NOW)
    expect(sorted.map((t) => t.id)).toEqual(['over', 'today', 'up', 'done'])
  })
  it('ne mute pas le tableau source', () => {
    const tasks = [{ dueAt: new Date(2026, 5, 20), status: 'PENDING' }, { dueAt: new Date(2026, 5, 1), status: 'PENDING' }]
    sortFollowUps(tasks, NOW)
    expect(tasks[0].dueAt.getDate()).toBe(20)
  })
})

/** Fonctions DB : complétion + compteurs assigné. */
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { completeFollowUp, followUpCounts } from '@/lib/hpp-followup'

describe('hpp-followup — DB', () => {
  it('completeFollowUp marque DONE avec completedAt/By', async () => {
    await cleanupDb()
    const staff = await db.user.create({ data: { email: 'fu@test.hpp', passwordHash: 'x', name: 'FU', role: 'COMMERCIAL' } })
    const c = await db.client.create({ data: { name: 'C', email: 'fu@x.cd', status: 'ACTIVE' } })
    const f = await db.followUp.create({ data: { clientId: c.id, assigneeId: staff.id, title: 'Relancer', dueAt: new Date(2026, 5, 10), createdBy: staff.id } })
    const done = await completeFollowUp(f.id, staff.id)
    expect(done.status).toBe('DONE')
    expect(done.completedAt).not.toBeNull()
    expect(done.completedBy).toBe(staff.id)
  })

  it('followUpCounts catégorise par assigné', async () => {
    await cleanupDb()
    const staff = await db.user.create({ data: { email: 'fu2@test.hpp', passwordHash: 'x', name: 'FU2', role: 'COMMERCIAL' } })
    const c = await db.client.create({ data: { name: 'C', email: 'fu2@x.cd', status: 'ACTIVE' } })
    const NOW = new Date(2026, 5, 15, 10, 0)
    await db.followUp.create({ data: { clientId: c.id, assigneeId: staff.id, title: 'Retard', dueAt: new Date(2026, 5, 10), createdBy: staff.id } })
    await db.followUp.create({ data: { clientId: c.id, assigneeId: staff.id, title: 'Auj', dueAt: new Date(2026, 5, 15, 23, 0), createdBy: staff.id } })
    await db.followUp.create({ data: { clientId: c.id, assigneeId: staff.id, title: 'Futur', dueAt: new Date(2026, 5, 20), createdBy: staff.id } })
    const counts = await followUpCounts(staff.id, NOW)
    expect(counts.overdue).toBe(1)
    expect(counts.today).toBe(1)
    expect(counts.upcoming).toBe(1)
  })
})
