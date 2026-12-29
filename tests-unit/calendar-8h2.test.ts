/**
 * Tests Phase 8H-2 — Calendrier in-app (hpp-calendar) + fix INC-8H-3
 * (agrégats revenus IA — comparaison INTEGER vs TEXT en SQL brut).
 *
 * DB de test dédiée (db/test-custom.db) via tests-unit/setup.ts.
 */
import { describe, it, expect } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { getCalendarEvents, validateCalendarRange, CALENDAR_MAX_RANGE_DAYS } from '@/lib/hpp-calendar'
import { buildAssistantContext } from '@/lib/hpp-ai-assistant'

const NOW = new Date(2026, 5, 15, 10, 0, 0) // 15 juin 2026 10:00 local

async function seed() {
  const admin = await db.user.create({ data: { email: 'cal-admin@test.hpp', passwordHash: 'x', name: 'Admin Cal', role: 'ADMIN' } })
  const commercial = await db.user.create({ data: { email: 'cal-comm@test.hpp', passwordHash: 'x', name: 'Comm Cal', role: 'COMMERCIAL' } })
  const c1 = await db.client.create({ data: { name: 'Client Cal 1', email: 'cal1@x.cd', status: 'ACTIVE', assignedToUserId: commercial.id } })
  const c2 = await db.client.create({ data: { name: 'Client Cal 2', email: 'cal2@x.cd', status: 'ACTIVE', assignedToUserId: commercial.id } })
  return { admin, commercial, c1, c2 }
}

// ---------- validateCalendarRange ----------

describe('hpp-calendar — validateCalendarRange', () => {
  const FROM = new Date('2026-06-01T00:00:00.000Z')
  it('range ≤ 90 jours → null', () => {
    expect(validateCalendarRange(FROM, new Date(FROM.getTime() + CALENDAR_MAX_RANGE_DAYS * 86400_000))).toBeNull()
  })
  it('range > 90 jours → RANGE_TOO_LARGE', () => {
    expect(validateCalendarRange(FROM, new Date(FROM.getTime() + (CALENDAR_MAX_RANGE_DAYS + 1) * 86400_000))).toBe('RANGE_TOO_LARGE')
  })
  it('from > to → INVALID_RANGE', () => {
    expect(validateCalendarRange(new Date('2026-06-10T00:00:00.000Z'), new Date('2026-06-01T00:00:00.000Z'))).toBe('INVALID_RANGE')
  })
  it('date invalide (NaN) → INVALID_RANGE', () => {
    expect(validateCalendarRange(new Date('not-a-date'), new Date('2026-06-01T00:00:00.000Z'))).toBe('INVALID_RANGE')
  })
})

// ---------- getCalendarEvents ----------

describe('hpp-calendar — getCalendarEvents', () => {
  it('retourne FollowUp (champs attendus : title, date, clientId, link)', async () => {
    await cleanupDb()
    const { commercial, c1 } = await seed()
    await db.followUp.create({ data: { clientId: c1.id, assigneeId: commercial.id, title: 'Rappeler devis', dueAt: new Date(Date.UTC(2026, 5, 15, 9, 30)), createdBy: commercial.id } })
    const events = await getCalendarEvents(new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 5, 30)), commercial.id, 'COMMERCIAL', NOW)
    expect(events).toHaveLength(1)
    expect(events[0].type).toBe('FOLLOWUP')
    expect(events[0].title).toBe('Rappeler devis')
    expect(events[0].clientId).toBe(c1.id)
    expect(events[0].link).toBe(`/gestion/clients/${c1.id}`)
    expect(events[0].date).toBe('2026-06-15T09:30:00.000Z')
    expect(events[0].time).toBe('09:30')
  })

  it('exclut status CANCELLED', async () => {
    await cleanupDb()
    const { commercial, c1 } = await seed()
    await db.followUp.create({ data: { clientId: c1.id, assigneeId: commercial.id, title: 'Annulée', dueAt: new Date(Date.UTC(2026, 5, 15)), status: 'CANCELLED', createdBy: commercial.id } })
    const events = await getCalendarEvents(new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 5, 30)), commercial.id, 'COMMERCIAL', NOW)
    expect(events).toHaveLength(0)
  })

  it('badges done (status DONE) et overdue (PENDING avant début du jour)', async () => {
    await cleanupDb()
    const { commercial, c1 } = await seed()
    await db.followUp.create({ data: { clientId: c1.id, assigneeId: commercial.id, title: 'Faite', dueAt: new Date(Date.UTC(2026, 5, 15, 8, 0)), status: 'DONE', createdBy: commercial.id } })
    await db.followUp.create({ data: { clientId: c1.id, assigneeId: commercial.id, title: 'En retard', dueAt: new Date(Date.UTC(2026, 5, 10)), createdBy: commercial.id } })
    const events = await getCalendarEvents(new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 5, 30)), commercial.id, 'COMMERCIAL', NOW)
    const done = events.find((e) => e.title === 'Faite')
    const overdue = events.find((e) => e.title === 'En retard')
    expect(done?.done).toBe(true)
    expect(done?.overdue).toBeFalsy()
    expect(overdue?.overdue).toBe(true)
    expect(overdue?.done).toBe(false)
  })

  it('RBAC : COMMERCIAL ne voit que SES followups · ADMIN voit tous', async () => {
    await cleanupDb()
    const { admin, commercial, c1, c2 } = await seed()
    await db.followUp.create({ data: { clientId: c1.id, assigneeId: commercial.id, title: 'Tâche commercial', dueAt: new Date(Date.UTC(2026, 5, 15)), createdBy: commercial.id } })
    await db.followUp.create({ data: { clientId: c2.id, assigneeId: admin.id, title: 'Tâche admin', dueAt: new Date(Date.UTC(2026, 5, 16)), createdBy: admin.id } })
    const scoped = await getCalendarEvents(new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 5, 30)), commercial.id, 'COMMERCIAL', NOW)
    expect(scoped).toHaveLength(1)
    expect(scoped[0].title).toBe('Tâche commercial')
    const all = await getCalendarEvents(new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 5, 30)), admin.id, 'ADMIN', NOW)
    expect(all).toHaveLength(2)
  })

  it('MassMessage MEETING avec meetingAt retourné · meetingAt null exclu · ANNOUNCEMENT exclu', async () => {
    await cleanupDb()
    const { admin } = await seed()
    await db.massMessage.create({ data: { reference: 'MSG-2026-0001', category: 'MEETING', title: 'Réunion mensuelle', content: 'Ordre du jour', channels: '["IN_APP"]', targetType: 'ALL_STAFF', targetData: '{}', meetingAt: new Date(Date.UTC(2026, 5, 20, 14, 0)), sentBy: admin.id } })
    await db.massMessage.create({ data: { reference: 'MSG-2026-0002', category: 'MEETING', title: 'Sans date', content: 'Pas de meetingAt', channels: '["IN_APP"]', targetType: 'ALL_STAFF', targetData: '{}', meetingAt: null, sentBy: admin.id } })
    await db.massMessage.create({ data: { reference: 'MSG-2026-0003', category: 'ANNOUNCEMENT', title: 'Annonce', content: 'Pas une réunion', channels: '["IN_APP"]', targetType: 'ALL_STAFF', targetData: '{}', meetingAt: new Date(Date.UTC(2026, 5, 21)), sentBy: admin.id } })
    const events = await getCalendarEvents(new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 5, 30)), admin.id, 'ADMIN', NOW)
    expect(events).toHaveLength(1)
    expect(events[0].type).toBe('MEETING')
    expect(events[0].title).toBe('Réunion mensuelle')
    expect(events[0].link).toBe('/gestion/messages')
    expect(events[0].time).toBe('14:00')
  })

  it('tri par date ASC puis type (FOLLOWUP avant MEETING à date égale)', async () => {
    await cleanupDb()
    const { admin, commercial, c1 } = await seed()
    await db.massMessage.create({ data: { reference: 'MSG-2026-0010', category: 'MEETING', title: 'Réunion 15', content: '-', channels: '["IN_APP"]', targetType: 'ALL_STAFF', targetData: '{}', meetingAt: new Date(Date.UTC(2026, 5, 15, 16, 0)), sentBy: admin.id } })
    await db.followUp.create({ data: { clientId: c1.id, assigneeId: commercial.id, title: 'Tâche 10', dueAt: new Date(Date.UTC(2026, 5, 10)), createdBy: commercial.id } })
    await db.followUp.create({ data: { clientId: c1.id, assigneeId: commercial.id, title: 'Tâche 15', dueAt: new Date(Date.UTC(2026, 5, 15, 12, 0)), createdBy: commercial.id } })
    const events = await getCalendarEvents(new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 5, 30)), admin.id, 'ADMIN', NOW)
    expect(events.map((e) => e.title)).toEqual(['Tâche 10', 'Tâche 15', 'Réunion 15'])
  })

  it('range > 90 jours via service → throw RANGE_TOO_LARGE', async () => {
    await expect(
      getCalendarEvents(new Date(Date.UTC(2026, 5, 1)), new Date(Date.UTC(2026, 11, 30)), 'u', 'ADMIN', NOW),
    ).rejects.toThrow('RANGE_TOO_LARGE')
  })
})

// ---------- INC-8H-3 : agrégats revenus IA (regression) ----------

describe('hpp-ai-assistant — INC-8H-3 fix revenus (regression)', () => {
  it('revenueMonth > 0 avec un paiement COMPLETED ce mois (INTEGER vs TEXT corrigé)', async () => {
    await cleanupDb()
    const { admin, c1 } = await seed()
    await db.payment.create({
      data: { reference: 'PAY-2026-0001', clientId: c1.id, amount: 150, currency: 'USD', method: 'M_PESA', paidAt: new Date(), status: 'COMPLETED', createdBy: admin.id },
    })
    const ctx = await buildAssistantContext(admin.id, 'ADMIN')
    expect(ctx.stats.revenueMonth).toBeGreaterThan(0)
    expect(ctx.stats.revenueMonth).toBe(150)
  })

  it('répartition mois courant / mois dernier (bornes monthStart)', async () => {
    await cleanupDb()
    const { admin, c1, c2 } = await seed()
    const ms0 = new Date()
    ms0.setUTCDate(1)
    ms0.setUTCHours(0, 0, 0, 0)
    const ms1 = new Date(ms0)
    ms1.setUTCMonth(ms1.getUTCMonth() - 1)
    await db.payment.create({ data: { reference: 'PAY-2026-0002', clientId: c1.id, amount: 100, currency: 'USD', method: 'CASH', paidAt: new Date(ms0.getTime() + 86400_000), status: 'COMPLETED', createdBy: admin.id } })
    await db.payment.create({ data: { reference: 'PAY-2026-0003', clientId: c2.id, amount: 50, currency: 'USD', method: 'CASH', paidAt: new Date(ms1.getTime() + 86400_000), status: 'COMPLETED', createdBy: admin.id } })
    const ctx = await buildAssistantContext(admin.id, 'ADMIN')
    expect(ctx.stats.revenueMonth).toBe(100)
    expect(ctx.stats.revenueLastMonth).toBe(50)
  })

  it('invoicesOverdue : dueAt dépassée comptée, dueAt future non comptée', async () => {
    await cleanupDb()
    const { admin, c1 } = await seed()
    const now = new Date()
    await db.invoice.create({ data: { clientId: c1.id, status: 'ISSUED', subtotal: 100, total: 100, amountPaid: 0, dueAt: new Date(now.getTime() - 86400_000), createdBy: admin.id } })
    await db.invoice.create({ data: { clientId: c1.id, status: 'ISSUED', subtotal: 100, total: 100, amountPaid: 0, dueAt: new Date(now.getTime() + 10 * 86400_000), createdBy: admin.id } })
    const ctx = await buildAssistantContext(admin.id, 'ADMIN')
    expect(ctx.stats.invoicesOverdue).toBe(1)
    expect(ctx.stats.invoicesUnpaid).toBe(2)
  })
})
