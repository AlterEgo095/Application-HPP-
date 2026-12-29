/** Tests tags (Phase 2 §3.7) — unicité (clientId, tag), renommage global propagé. */
import { describe, it, expect, beforeEach } from 'vitest'
import { addTagToClient, renameTagEverywhere, deleteTagEverywhere, normalizeTag, DEFAULT_TAGS } from '@/lib/hpp-tags'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'

let userA: { id: string }
let c1: { id: string }
let c2: { id: string }

beforeEach(async () => {
  await cleanupDb()
  userA = await db.user.create({ data: { email: 'staff-tags@test.hpp', passwordHash: 'x', name: 'Staff Tags', role: 'ADMIN' } })
  c1 = await db.client.create({ data: { name: 'Client Un', email: 'c1@test.cd', status: 'ACTIVE' } })
  c2 = await db.client.create({ data: { name: 'Client Deux', email: 'c2@test.cd', status: 'ACTIVE' } })
})

describe('hpp-tags', () => {
  it('normalizeTag trim + espaces réduits', () => {
    expect(normalizeTag('  VIP   premium ')).toBe('VIP premium')
  })

  it('DEFAULT_TAGS : 6 tags prédéfinis avec couleurs', () => {
    expect(DEFAULT_TAGS).toHaveLength(6)
    expect(DEFAULT_TAGS.map((t) => t.tag)).toContain('VIP')
    expect(DEFAULT_TAGS.map((t) => t.tag)).toContain('Mauvais payeur')
    expect(DEFAULT_TAGS.every((t) => /^#[0-9A-Fa-f]{6}$/.test(t.color))).toBe(true)
  })

  it('addTagToClient crée le tag', async () => {
    const t = await addTagToClient(c1.id, 'VIP', '#FFB020', userA.id)
    expect(t.tag).toBe('VIP')
    expect(t.clientId).toBe(c1.id)
  })

  it('addTagToClient idempotent (upsert même tag)', async () => {
    await addTagToClient(c1.id, 'VIP', '#FFB020', userA.id)
    await addTagToClient(c1.id, 'VIP', '#FFB020', userA.id)
    const rows = await db.clientTag.findMany({ where: { clientId: c1.id } })
    expect(rows).toHaveLength(1)
  })

  it('addTagToClient : même tag sur 2 clients = 2 lignes (unicité par client)', async () => {
    await addTagToClient(c1.id, 'VIP', '#FFB020', userA.id)
    await addTagToClient(c2.id, 'VIP', '#FFB020', userA.id)
    const rows = await db.clientTag.findMany({ where: { tag: 'VIP' } })
    expect(rows).toHaveLength(2)
  })

  it('addTagToClient : tag vide ou trop long rejeté', async () => {
    await expect(addTagToClient(c1.id, '  ', '#FFB020', userA.id)).rejects.toThrow('TAG_INVALIDE')
    await expect(addTagToClient(c1.id, 'x'.repeat(41), '#FFB020', userA.id)).rejects.toThrow('TAG_INVALIDE')
  })

  it('renameTagEverywhere propage sur toutes les occurrences', async () => {
    await addTagToClient(c1.id, 'Importateur', '#0B5FFF', userA.id)
    await addTagToClient(c2.id, 'Importateur', '#0B5FFF', userA.id)
    const r = await renameTagEverywhere('Importateur', 'Import Pro')
    expect(r.updated).toBe(2)
    expect(await db.clientTag.count({ where: { tag: 'Import Pro' } })).toBe(2)
    expect(await db.clientTag.count({ where: { tag: 'Importateur' } })).toBe(0)
  })

  it('renameTagEverywhere déduplique si le client a déjà le nouveau tag', async () => {
    await addTagToClient(c1.id, 'Importateur', '#0B5FFF', userA.id)
    await addTagToClient(c1.id, 'Import Pro', '#00D4AA', userA.id)
    await addTagToClient(c2.id, 'Importateur', '#0B5FFF', userA.id)
    const r = await renameTagEverywhere('Importateur', 'Import Pro')
    expect(r.removedDuplicates).toBe(1)
    const c1tags = await db.clientTag.findMany({ where: { clientId: c1.id } })
    expect(c1tags).toHaveLength(1)
    expect(c1tags[0].tag).toBe('Import Pro')
  })

  it('deleteTagEverywhere marque "(supprimé)"', async () => {
    await addTagToClient(c1.id, 'Mauvais payeur', '#E5484D', userA.id)
    const r = await deleteTagEverywhere('Mauvais payeur')
    expect(r.updated).toBe(1)
    const rows = await db.clientTag.findMany({ where: { clientId: c1.id } })
    expect(rows[0].tag).toBe('Mauvais payeur (supprimé)')
  })
})
