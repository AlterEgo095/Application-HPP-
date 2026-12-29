/** Tests soft delete + timeline unifiée (Phase 2 §3.2 onglet 1 + interdits 18). */
import { describe, it, expect, beforeEach } from 'vitest'
import { softDeleteClient, restoreClient, softDeleteNote, cancelFollowUp, NOT_ARCHIVED } from '@/lib/hpp-soft-delete'
import { getClientTimeline, getClientCounts } from '@/lib/hpp-timeline'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'

beforeEach(async () => {
  await cleanupDb()
})

describe('hpp-soft-delete', () => {
  it('softDeleteClient archive avec userId + note de raison', async () => {
    const staff = await db.user.create({ data: { email: 'sd@test.hpp', passwordHash: 'x', name: 'SD', role: 'ADMIN' } })
    const c = await db.client.create({ data: { name: 'C', email: 'sd@x.cd', status: 'ACTIVE' } })
    await softDeleteClient(c.id, staff.id, 'Doublon détecté')
    const row = await db.client.findUniqueOrThrow({ where: { id: c.id } })
    expect(row.archivedAt).not.toBeNull()
    expect(row.archivedBy).toBe(staff.id)
    const notes = await db.clientNote.findMany({ where: { clientId: c.id } })
    expect(notes[0].content).toContain('Doublon détecté')
    // Restaurable
    await restoreClient(c.id)
    const row2 = await db.client.findUniqueOrThrow({ where: { id: c.id } })
    expect(row2.archivedAt).toBeNull()
  })

  it('softDeleteNote ne supprime pas physiquement', async () => {
    const staff = await db.user.create({ data: { email: 'sd2@test.hpp', passwordHash: 'x', name: 'SD', role: 'ADMIN' } })
    const c = await db.client.create({ data: { name: 'C', email: 'sd2@x.cd', status: 'ACTIVE' } })
    const n = await db.clientNote.create({ data: { clientId: c.id, authorId: staff.id, content: 'x' } })
    await softDeleteNote(n.id)
    expect(await db.clientNote.count({ where: { id: n.id } })).toBe(1)
    expect(await db.clientNote.count({ where: { id: n.id, archivedAt: null } })).toBe(0)
  })

  it('cancelFollowUp passe status CANCELLED (pas de delete physique)', async () => {
    const staff = await db.user.create({ data: { email: 'sd3@test.hpp', passwordHash: 'x', name: 'SD', role: 'ADMIN' } })
    const c = await db.client.create({ data: { name: 'C', email: 'sd3@x.cd', status: 'ACTIVE' } })
    const f = await db.followUp.create({ data: { clientId: c.id, assigneeId: staff.id, title: 'T', dueAt: new Date(), createdBy: staff.id } })
    await cancelFollowUp(f.id)
    const row = await db.followUp.findUniqueOrThrow({ where: { id: f.id } })
    expect(row.status).toBe('CANCELLED')
  })

  it('NOT_ARCHIVED : filtre Prisma standard', () => {
    expect(NOT_ARCHIVED).toEqual({ archivedAt: null })
  })
})

describe('hpp-timeline', () => {
  it('fusionne toutes les sources, tri DESC, counts par onglet', async () => {
    const staff = await db.user.create({ data: { email: 'tl@test.hpp', passwordHash: 'x', name: 'TL', role: 'COMMERCIAL' } })
    const c = await db.client.create({ data: { name: 'Timeline Client', email: 'tl@x.cd', status: 'ACTIVE' } })
    const t0 = new Date(2026, 2, 1, 9, 0)
    const t1 = new Date(2026, 2, 2, 9, 0)
    const t2 = new Date(2026, 2, 3, 9, 0)

    await db.clientNote.create({ data: { clientId: c.id, authorId: staff.id, type: 'CALL', content: 'Appel de suivi', createdAt: t2 } })
    await db.quote.create({ data: { number: 'DEV-2026-0101', clientId: c.id, subtotal: 10, total: 12, createdBy: staff.id, createdAt: t1, lines: { create: [{ description: 'Ligne', quantity: 1, unitPrice: 10, total: 10, position: 0 }] } } })
    await db.shipment.create({ data: { number: 'EXP-2026-0101', trackingId: 'TRK-0101', clientId: c.id, origin: 'Kin', destination: 'Lubumbashi', createdAt: t0 } })
    await db.payment.create({ data: { reference: 'PAY-2026-0101', clientId: c.id, amount: 25, method: 'ORANGE', status: 'COMPLETED', paidAt: t0, createdAt: t0, createdBy: staff.id } })
    await db.claim.create({ data: { reference: 'REC-2026-0101', clientId: c.id, subject: 'Retard', description: 'x', createdAt: t0 } })
    await db.clientTag.create({ data: { clientId: c.id, tag: 'VIP', color: '#FFB020', createdBy: staff.id, createdAt: t0 } })
    await db.followUp.create({ data: { clientId: c.id, assigneeId: staff.id, title: 'Relancer devis', dueAt: t1, createdBy: staff.id, createdAt: t0 } })
    await db.auditLog.create({ data: { actorId: staff.id, actorRole: 'COMMERCIAL', action: 'CLIENT_UPDATED', entity: 'Client', entityId: c.id, createdAt: t0 } })

    const events = await getClientTimeline(c.id)
    const kinds = events.map((e) => e.kind)
    expect(kinds).toContain('NOTE')
    expect(kinds).toContain('QUOTE')
    expect(kinds).toContain('SHIPMENT')
    expect(kinds).toContain('PAYMENT')
    expect(kinds).toContain('CLAIM')
    expect(kinds).toContain('TAG')
    expect(kinds).toContain('FOLLOWUP')
    expect(kinds).toContain('AUDIT')
    // Tri DESC
    const times = events.map((e) => e.at)
    expect(times.every((t, i) => i === 0 || times[i - 1] >= t)).toBe(true)

    const counts = await getClientCounts(c.id)
    expect(counts.notes).toBe(1)
    expect(counts.quotes).toBe(1)
    expect(counts.shipments).toBe(1)
    expect(counts.payments).toBe(1)
    expect(counts.claims).toBe(1)
    expect(counts.followUpsPending).toBe(1)
  })

  it('cursor before : pagination chronologique', async () => {
    const staff = await db.user.create({ data: { email: 'tl2@test.hpp', passwordHash: 'x', name: 'TL2', role: 'COMMERCIAL' } })
    const c = await db.client.create({ data: { name: 'TL2', email: 'tl2@x.cd', status: 'ACTIVE' } })
    for (let i = 0; i < 5; i++) {
      await db.clientNote.create({
        data: { clientId: c.id, authorId: staff.id, content: `note ${i}`, createdAt: new Date(2026, 0, i + 1) },
      })
    }
    const page1 = await getClientTimeline(c.id, undefined, 3)
    expect(page1).toHaveLength(3)
    const cursor = new Date(page1[page1.length - 1].at)
    const page2 = await getClientTimeline(c.id, cursor, 3)
    expect(page2.length).toBeGreaterThan(0)
    // Pas de chevauchement
    const ids1 = new Set(page1.map((e) => e.id))
    expect(page2.every((e) => !ids1.has(e.id))).toBe(true)
  })
})
