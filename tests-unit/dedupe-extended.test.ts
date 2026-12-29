/**
 * Phase 7.8 — complément coverage hpp-dedupe : findClientMatches (structuré),
 * entrées vides (email/phone null → court-circuit), même client par email+phone,
 * clients distincts. DB test-custom.db dédiée.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { findClientByEmail, findClientByPhone, findClientMatches, findQuoteRequestDuplicates } from '@/lib/hpp-dedupe'

beforeEach(async () => {
  await cleanupDb()
})

describe('findClientMatches (Phase 7.8)', () => {
  it('aucune entrée → matches vides', async () => {
    const r = await findClientMatches(null, null)
    expect(r).toEqual({ byEmail: null, byPhone: null, best: null })
  })

  it('client trouvé par email ET phone (même client) → byPhone null, best = client', async () => {
    await db.client.create({ data: { name: 'Même Client', email: 'meme@mail.cd', phone: '+243900000010', status: 'ACTIVE' } })
    const r = await findClientMatches('MEME@mail.cd', '+243 900-000-010')
    expect(r.byEmail?.name).toBe('Même Client')
    expect(r.byPhone).toBeNull() // même client → pas de doublon distinct
    expect(r.best?.name).toBe('Même Client')
  })

  it('clients distincts par email et phone → les deux + best = email prioritaire', async () => {
    await db.client.create({ data: { name: 'Par Email', email: 'par-email@mail.cd', status: 'ACTIVE' } })
    await db.client.create({ data: { name: 'Par Phone', phone: '+243900000011', status: 'ACTIVE' } })
    const r = await findClientMatches('par-email@mail.cd', '+243900000011')
    expect(r.byEmail?.name).toBe('Par Email')
    expect(r.byPhone?.name).toBe('Par Phone')
    expect(r.best?.name).toBe('Par Email')
  })

  it('seulement le phone → byEmail null, best = phone', async () => {
    await db.client.create({ data: { name: 'Solo Phone', phone: '+243900000012', status: 'ACTIVE' } })
    const r = await findClientMatches(null, '+243900000012')
    expect(r.byEmail).toBeNull()
    expect(r.byPhone?.name).toBe('Solo Phone')
    expect(r.best?.name).toBe('Solo Phone')
  })

  it('clients archivés exclus des matches', async () => {
    await db.client.create({ data: { name: 'Ghost', email: 'ghost2@mail.cd', phone: '+243900000013', status: 'ACTIVE', archivedAt: new Date() } })
    const r = await findClientMatches('ghost2@mail.cd', '+243900000013')
    expect(r.byEmail).toBeNull()
    expect(r.byPhone).toBeNull()
    expect(r.best).toBeNull()
  })
})

describe('court-circuits entrées vides (Phase 7.8)', () => {
  it('findClientByEmail(null/empty) → null sans requête SQL', async () => {
    expect(await findClientByEmail(null)).toBeNull()
    expect(await findClientByEmail('   ')).toBeNull()
    expect(await findClientByEmail('')).toBeNull()
  })

  it('findClientByPhone(null/empty) → null sans requête SQL', async () => {
    expect(await findClientByPhone(null)).toBeNull()
    expect(await findClientByPhone('   ')).toBeNull()
    expect(await findClientByPhone('')).toBeNull()
  })

  it('findQuoteRequestDuplicates sans email ni contact → [] sans requête', async () => {
    expect(await findQuoteRequestDuplicates({})).toEqual([])
    expect(await findQuoteRequestDuplicates({ email: null, contact: null })).toEqual([])
  })
})
