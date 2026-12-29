/** Tests fusion clients (Phase 2 §3.9 + interdits 21) — transaction atomique, counts, rollback. */
import { describe, it, expect, beforeEach } from 'vitest'
import { mergeClients, MergeError, countMergeableEntities } from '@/lib/hpp-client-merge'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'

beforeEach(async () => {
  await cleanupDb()
})

async function seed() {
  const staff = await db.user.create({ data: { email: 'merger@test.hpp', passwordHash: 'x', name: 'Merger', role: 'ADMIN' } })
  const primary = await db.client.create({ data: { name: 'Primaire SARL', email: 'primary@test.cd', status: 'ACTIVE' } })
  const secondary = await db.client.create({ data: { name: 'Secondaire SPRL', email: 'secondary@test.cd', status: 'ACTIVE' } })

  // Entités métier sur le secondaire
  await db.quote.create({ data: { number: 'DEV-2026-9001', clientId: secondary.id, subtotal: 100, total: 116, createdBy: staff.id, lines: { create: [{ description: 'Ligne test', quantity: 1, unitPrice: 100, total: 100, position: 0 }] } } })
  await db.order.create({ data: { number: 'CMD-2026-9001', clientId: secondary.id, total: 116, createdBy: staff.id, lines: { create: [{ description: 'Ligne test', quantity: 1, unitPrice: 116, total: 116, position: 0 }] } } })
  await db.shipment.create({ data: { number: 'EXP-2026-9001', trackingId: 'TRK-9001', clientId: secondary.id, origin: 'Kin', destination: 'Goma' } })
  await db.document.create({ data: { uuid: 'u-9001', clientId: secondary.id, docType: 'OTHER', path: '/uploads/x.pdf', mimeType: 'application/pdf', sizeBytes: 1 } })
  await db.payment.create({ data: { reference: 'PAY-2026-9001', clientId: secondary.id, amount: 50, method: 'M_PESA', status: 'COMPLETED', paidAt: new Date(), createdBy: staff.id } })
  await db.claim.create({ data: { reference: 'REC-2026-9001', clientId: secondary.id, subject: 'Colis', description: 'Retard' } })
  await db.quoteRequest.create({ data: { reference: 'HPP-2026-9001', name: 'S', contact: '+243900000001', service: 'AIR', status: 'CONVERTED', convertedClientId: secondary.id } })
  await db.followUp.create({ data: { clientId: secondary.id, assigneeId: staff.id, title: 'Rappeler', dueAt: new Date(2026, 6, 1), createdBy: staff.id } })

  // Doublons : même tag + même note sur les 2 clients
  await db.clientTag.create({ data: { clientId: primary.id, tag: 'VIP', color: '#FFB020', createdBy: staff.id } })
  await db.clientTag.create({ data: { clientId: secondary.id, tag: 'VIP', color: '#FFB020', createdBy: staff.id } })
  await db.clientTag.create({ data: { clientId: secondary.id, tag: 'Exportateur', color: '#00D4AA', createdBy: staff.id } })
  await db.clientNote.create({ data: { clientId: primary.id, authorId: staff.id, content: 'Doublon exact' } })
  await db.clientNote.create({ data: { clientId: secondary.id, authorId: staff.id, content: 'Doublon exact' } })
  await db.clientNote.create({ data: { clientId: secondary.id, authorId: staff.id, content: 'Note unique secondaire' } })

  return { staff, primary, secondary }
}

describe('hpp-client-merge', () => {
  it('refuse la self-fusion', async () => {
    const { staff, primary } = await seed()
    await expect(mergeClients({ primaryClientId: primary.id, secondaryClientId: primary.id, mergedBy: staff.id, reason: 'Raison test de fusion' })).rejects.toMatchObject({ code: 'SELF_MERGE' })
  })

  it('refuse une raison < 10 caractères', async () => {
    const { staff, primary, secondary } = await seed()
    await expect(mergeClients({ primaryClientId: primary.id, secondaryClientId: secondary.id, mergedBy: staff.id, reason: 'court' })).rejects.toMatchObject({ code: 'REASON_TOO_SHORT' })
  })

  it('refuse client secondaire archivé', async () => {
    const { staff, primary, secondary } = await seed()
    await db.client.update({ where: { id: secondary.id }, data: { archivedAt: new Date() } })
    await expect(mergeClients({ primaryClientId: primary.id, secondaryClientId: secondary.id, mergedBy: staff.id, reason: 'Raison test de fusion' })).rejects.toMatchObject({ code: 'ALREADY_ARCHIVED' })
  })

  it('fusion complète : toutes les relations migrent, dédoublonnage, log, archivage', async () => {
    const { staff, primary, secondary } = await seed()
    const res = await mergeClients({ primaryClientId: primary.id, secondaryClientId: secondary.id, mergedBy: staff.id, reason: 'Raison test de fusion complète' })

    // Entités métier migrées
    expect(await db.quote.count({ where: { clientId: primary.id } })).toBe(1)
    expect(await db.order.count({ where: { clientId: primary.id } })).toBe(1)
    expect(await db.shipment.count({ where: { clientId: primary.id } })).toBe(1)
    expect(await db.document.count({ where: { clientId: primary.id } })).toBe(1)
    expect(await db.payment.count({ where: { clientId: primary.id } })).toBe(1)
    expect(await db.claim.count({ where: { clientId: primary.id } })).toBe(1)
    expect(await db.quoteRequest.count({ where: { convertedClientId: primary.id } })).toBe(1)
    expect(await db.followUp.count({ where: { clientId: primary.id } })).toBe(1)

    // Tags dédoublonnés : VIP (dup) supprimé, Exportateur migré
    expect(res.migratedCounts.tagsMoved).toBe(1)
    expect(res.migratedCounts.tagsDropped).toBe(1)
    const tags = await db.clientTag.findMany({ where: { clientId: primary.id } })
    expect(tags.map((t) => t.tag).sort()).toEqual(['Exportateur', 'VIP'])

    // Notes dédoublonnées : "Doublon exact" archivé, "Note unique" migrée
    expect(res.migratedCounts.notesMoved).toBe(1)
    expect(res.migratedCounts.notesDropped).toBe(1)
    const notes = await db.clientNote.findMany({ where: { clientId: primary.id, archivedAt: null } })
    expect(notes.some((n) => n.content === 'Note unique secondaire')).toBe(true)

    // Secondaire archivé
    const sec = await db.client.findUniqueOrThrow({ where: { id: secondary.id } })
    expect(sec.archivedAt).not.toBeNull()
    expect(sec.archivedBy).toBe(staff.id)

    // Log obligatoire + counts JSON
    const log = await db.clientMergeLog.findUniqueOrThrow({ where: { id: res.mergeLogId } })
    expect(log.primaryClientId).toBe(primary.id)
    expect(log.secondaryClientId).toBe(secondary.id)
    const counts = JSON.parse(log.migratedCounts) as Record<string, number>
    expect(counts.quotes).toBe(1)
    expect(counts.shipments).toBe(1)
  })

  it('email du secondaire hérité si primaire sans email', async () => {
    const { staff, primary, secondary } = await seed()
    await db.client.update({ where: { id: primary.id }, data: { email: null } })
    await mergeClients({ primaryClientId: primary.id, secondaryClientId: secondary.id, mergedBy: staff.id, reason: 'Raison test de fusion' })
    const p = await db.client.findUniqueOrThrow({ where: { id: primary.id } })
    expect(p.email).toBe('secondary@test.cd')
  })

  it('countMergeableEntities compte avant fusion', async () => {
    const { secondary } = await seed()
    const c = await countMergeableEntities(secondary.id)
    expect(c.quotes).toBe(1)
    expect(c.shipments).toBe(1)
    expect(c.claims).toBe(1)
    expect(c.tags).toBe(2)
    expect(c.notes).toBe(2)
  })
})
