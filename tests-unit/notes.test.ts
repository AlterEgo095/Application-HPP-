/** Tests notes internes (Phase 2 §3.6) — tri épinglées d'abord, soft delete. */
import { describe, it, expect, beforeEach } from 'vitest'
import { listNotes, isValidNoteType, NOTE_TYPES } from '@/lib/hpp-notes'
import { softDeleteNote } from '@/lib/hpp-soft-delete'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'

beforeEach(async () => {
  await cleanupDb()
})

describe('hpp-notes', () => {
  it('NOTE_TYPES valides', () => {
    expect(NOTE_TYPES).toEqual(['NOTE', 'CALL', 'EMAIL', 'MEETING', 'OTHER'])
    expect(isValidNoteType('CALL')).toBe(true)
    expect(isValidNoteType('X')).toBe(false)
  })

  it('listNotes : épinglées d\'abord puis date DESC', async () => {
    const staff = await db.user.create({ data: { email: 'note@test.hpp', passwordHash: 'x', name: 'Staff', role: 'COMMERCIAL' } })
    const c = await db.client.create({ data: { name: 'C', email: 'c@n.cd', status: 'ACTIVE' } })
    const old = new Date(2026, 0, 1)
    const mid = new Date(2026, 0, 2)
    const newD = new Date(2026, 0, 3)
    await db.clientNote.create({ data: { clientId: c.id, authorId: staff.id, type: 'NOTE', content: 'ancienne', createdAt: old, updatedAt: old } })
    await db.clientNote.create({ data: { clientId: c.id, authorId: staff.id, type: 'CALL', content: 'récente', createdAt: newD, updatedAt: newD } })
    await db.clientNote.create({ data: { clientId: c.id, authorId: staff.id, type: 'EMAIL', content: 'épinglée ancienne', pinned: true, createdAt: mid, updatedAt: mid } })
    const notes = await listNotes(c.id)
    expect(notes.map((n) => n.content)).toEqual(['épinglée ancienne', 'récente', 'ancienne'])
  })

  it('listNotes exclut les notes archivées (soft delete)', async () => {
    const staff = await db.user.create({ data: { email: 'note2@test.hpp', passwordHash: 'x', name: 'Staff', role: 'COMMERCIAL' } })
    const c = await db.client.create({ data: { name: 'C2', email: 'c2@n.cd', status: 'ACTIVE' } })
    const n = await db.clientNote.create({ data: { clientId: c.id, authorId: staff.id, type: 'NOTE', content: 'à supprimer' } })
    await softDeleteNote(n.id)
    const notes = await listNotes(c.id)
    expect(notes).toHaveLength(0)
    // La note existe toujours en DB (pas de delete physique)
    expect(await db.clientNote.count({ where: { id: n.id } })).toBe(1)
  })
})
