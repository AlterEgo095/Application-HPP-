/** Tests déduplication (Phase 2 §3.3) — email d'abord, phone ensuite, computeDuplicateOf. */
import { describe, it, expect, beforeEach } from 'vitest'
import { findClientByEmail, findClientByPhone, findQuoteRequestDuplicates, computeDuplicateOf, normalizeEmail, normalizePhone } from '@/lib/hpp-dedupe'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'

beforeEach(async () => {
  await cleanupDb()
})

describe('hpp-dedupe', () => {
  it('normalizeEmail : trim + lowercase', () => {
    expect(normalizeEmail('  Jean.X@Mail.CD ')).toBe('jean.x@mail.cd')
    expect(normalizeEmail(null)).toBe(null)
    expect(normalizeEmail('   ')).toBe(null)
  })
  it('normalizePhone : supprime espaces/points/tirets/parenthèses', () => {
    expect(normalizePhone('+243 900-00.00(1)')).toBe('+24390000001')
    expect(normalizePhone(null)).toBe(null)
  })

  it('findClientByEmail normalisé insensible à la casse', async () => {
    await db.client.create({ data: { name: 'A', email: 'Jean@Mail.CD', status: 'ACTIVE' } })
    const hit = await findClientByEmail('jean@mail.cd')
    expect(hit?.email).toBe('Jean@Mail.CD')
  })

  it('findClientByEmail ignore les clients archivés', async () => {
    await db.client.create({ data: { name: 'A', email: 'ghost@mail.cd', status: 'ACTIVE', archivedAt: new Date() } })
    expect(await findClientByEmail('ghost@mail.cd')).toBeNull()
  })

  it('findClientByPhone normalise les formats', async () => {
    await db.client.create({ data: { name: 'B', phone: '+243 900 000 001', status: 'ACTIVE' } })
    expect((await findClientByPhone('+243900000001'))?.name).toBe('B')
    expect((await findClientByPhone('+243.900-000001'))?.name).toBe('B')
    expect(await findClientByPhone('+243111111111')).toBeNull()
  })

  it('findQuoteRequestDuplicates : même email sur demande NEW', async () => {
    await db.quoteRequest.create({ data: { reference: 'HPP-2026-0001', name: 'X', contact: '+243900000002', email: 'dup@x.cd', service: 'AIR', status: 'NEW' } })
    const dups = await findQuoteRequestDuplicates({ email: 'DUP@x.cd' })
    expect(dups).toHaveLength(1)
    expect(dups[0].reference).toBe('HPP-2026-0001')
  })

  it('findQuoteRequestDuplicates : même contact (phone)', async () => {
    await db.quoteRequest.create({ data: { reference: 'HPP-2026-0002', name: 'Y', contact: '+243 900-000 003', service: 'SEA', status: 'TRIAGED' } })
    const dups = await findQuoteRequestDuplicates({ contact: '+243900000003' })
    expect(dups).toHaveLength(1)
  })

  it('findQuoteRequestDuplicates ignore CONVERTED/ARCHIVED', async () => {
    await db.quoteRequest.create({ data: { reference: 'HPP-2026-0004', name: 'Z', contact: '+243900000004', email: 'conv@x.cd', service: 'AIR', status: 'CONVERTED' } })
    const dups = await findQuoteRequestDuplicates({ email: 'conv@x.cd' })
    expect(dups).toHaveLength(0)
  })

  it('findQuoteRequestDuplicates exclut soi-même (id)', async () => {
    const me = await db.quoteRequest.create({ data: { reference: 'HPP-2026-0005', name: 'M', contact: '+243900000005', email: 'me@x.cd', service: 'AIR', status: 'NEW' } })
    const dups = await findQuoteRequestDuplicates({ id: me.id, email: 'me@x.cd' })
    expect(dups).toHaveLength(0)
  })

  it('computeDuplicateOf renvoie l\'id de l\'original', async () => {
    const orig = await db.quoteRequest.create({ data: { reference: 'HPP-2026-0006', name: 'O', contact: '+243900000006', email: 'orig@x.cd', service: 'AIR', status: 'NEW' } })
    const newReq = await db.quoteRequest.create({ data: { reference: 'HPP-2026-0007', name: 'N', contact: '+243900000006', email: 'orig@x.cd', service: 'AIR', status: 'NEW' } })
    const dup = await computeDuplicateOf({ id: newReq.id, email: 'orig@x.cd', contact: '+243900000006' })
    expect(dup).toBe(orig.id)
  })

  it('computeDuplicateOf sans doublon → null', async () => {
    const r = await db.quoteRequest.create({ data: { reference: 'HPP-2026-0008', name: 'S', contact: '+243999999999', email: 'solo@x.cd', service: 'AIR', status: 'NEW' } })
    expect(await computeDuplicateOf({ id: r.id, email: 'other@x.cd', contact: '+243888888888' })).toBeNull()
  })
})
