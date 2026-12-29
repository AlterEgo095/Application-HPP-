/**
 * Phase 7.5 GAP-ADMIN-2 — tests hpp-audit-viewer.ts.
 * Couvre : filtres combinables (acteur, action, entité, période, critical, search),
 * pagination cursor (keyset, pas d'overlap ni de trou), export CSV (comptage,
 * format, colonnes), facettes, CRITICAL_ACTIONS constantes.
 *
 * DB : test-custom.db dédiée. next/headers mocké.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}))

import { db } from '@/lib/db'
import { hashPassword } from '@/lib/hpp-auth'
import { CRITICAL_ACTIONS, auditFacets, exportAuditCsv, listAudit } from '@/lib/hpp-audit-viewer'
import { csvCell, csvBuild, exportFileName } from '@/lib/hpp-csv'
import { cleanupDb } from './cleanup'

let adminId = ''
let commId = ''

async function seedAudit(actorId: string, action: string, minutesAgo: number, entity = 'Test', meta?: string) {
  return db.auditLog.create({
    data: { actorId, actorRole: 'ADMIN', action, entity, entityId: 'e-1', meta, createdAt: new Date(Date.now() - minutesAgo * 60_000) },
  })
}

beforeAll(async () => {
  await cleanupDb()
  const admin = await db.user.create({
    data: { email: `p75-aud-${Date.now()}@test.hpph.net`, passwordHash: await hashPassword('Aud!2026x'), name: 'Audit Admin', role: 'ADMIN' },
  })
  adminId = admin.id
  const comm = await db.user.create({
    data: { email: `p75-audc-${Date.now()}@test.hpph.net`, passwordHash: await hashPassword('Aud!2026x'), name: 'Audit Comm', role: 'COMMERCIAL' },
  })
  commId = comm.id
  // 120 lignes : ADMIN 100 (mix LOGIN/SCOPE_VIOLATION/INVOICE_VOIDED), COMM 20
  for (let i = 0; i < 100; i++) {
    const action = i % 10 === 0 ? 'SCOPE_VIOLATION' : i % 7 === 0 ? 'INVOICE_VOIDED' : 'LOGIN'
    await seedAudit(adminId, action, 100 - i, 'Invoice', `{"idx":${i},"email":"x${i}@t.net"}`)
  }
  for (let i = 0; i < 20; i++) {
    await db.auditLog.create({
      data: { actorId: commId, actorRole: 'COMMERCIAL', action: 'UPDATE', entity: 'Client', entityId: 'c-1', createdAt: new Date(Date.now() - (200 - i) * 60_000) },
    })
  }
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('listAudit — pagination cursor', () => {
  it('page 1 = 100 lignes triées createdAt DESC + nextCursor', async () => {
    const p1 = await listAudit({})
    expect(p1.items.length).toBe(100)
    expect(p1.nextCursor).not.toBeNull()
    for (let i = 1; i < p1.items.length; i++) {
      expect(new Date(p1.items[i - 1].createdAt).getTime()).toBeGreaterThanOrEqual(new Date(p1.items[i].createdAt).getTime())
    }
  })

  it('page 2 via cursor → pas d\u2019overlap ni de trou, couvre les 120', async () => {
    const p1 = await listAudit({})
    const p2 = await listAudit({}, p1.nextCursor!)
    expect(p2.items.length).toBe(20)
    const ids1 = new Set(p1.items.map((i) => i.id))
    for (const it of p2.items) expect(ids1.has(it.id)).toBe(false)
    // dernière page → cursor épuisé (null)
    expect(p2.nextCursor).toBeNull()
  })

  it('cursor invalide → traité comme 1re page (pas de crash)', async () => {
    const p = await listAudit({}, 'garbage-cursor!!')
    expect(p.items.length).toBe(100)
  })
})

describe('listAudit — filtres', () => {
  it('filtre actorId', async () => {
    const p = await listAudit({ actorId: commId })
    expect(p.items.length).toBe(20)
    expect(p.items.every((i) => i.actorId === commId)).toBe(true)
    expect(p.items.every((i) => i.actorName === 'Audit Comm')).toBe(true)
  })

  it('filtre action INVOICE_VOIDED → uniquement les void', async () => {
    const p = await listAudit({ action: 'INVOICE_VOIDED' })
    expect(p.items.length).toBeGreaterThan(0)
    expect(p.items.every((i) => i.action === 'INVOICE_VOIDED')).toBe(true)
  })

  it('filtre critical=true → seulement SCOPE_VIOLATION / INVOICE_VOIDED etc.', async () => {
    const p = await listAudit({ critical: true })
    expect(p.items.length).toBeGreaterThan(0)
    expect(p.items.every((i) => (CRITICAL_ACTIONS as readonly string[]).includes(i.action))).toBe(true)
    expect(p.items.every((i) => i.critical)).toBe(true)
  })

  it('filtre entity + entityId (contains)', async () => {
    const p = await listAudit({ entity: 'Client' })
    expect(p.items.length).toBe(20)
    const q = await listAudit({ entityId: 'e-' })
    expect(q.items.length).toBe(100)
  })

  it('filtre période dateFrom/dateTo', async () => {
    // fenêtre 50 min → 10 min : lignes seedées à 50..10 min (41 lignes ± dérive horloge)
    const from = new Date(Date.now() - 50 * 60_000).toISOString()
    const to = new Date(Date.now() - 10 * 60_000).toISOString()
    const p = await listAudit({ dateFrom: from, dateTo: to })
    expect(p.items.length).toBeGreaterThanOrEqual(39)
    expect(p.items.length).toBeLessThanOrEqual(42)
  })

  it('filtre search dans meta', async () => {
    const p = await listAudit({ search: 'x42@t.net' })
    expect(p.items.length).toBe(1)
    expect(p.items[0].meta).toContain('42')
  })

  it('filtres combinés actor + action + critical', async () => {
    const p = await listAudit({ actorId: adminId, action: 'SCOPE_VIOLATION', critical: true })
    expect(p.items.length).toBe(10)
  })
})

describe('exportAuditCsv', () => {
  it('retourne header conforme + rows dans l\u2019ordre DESC', async () => {
    const { header, rows, truncated } = await exportAuditCsv({})
    expect(header).toEqual(['timestamp', 'actorEmail', 'actorRole', 'action', 'entity', 'entityId', 'meta'])
    expect(rows.length).toBe(120)
    expect(truncated).toBe(false)
    expect(String(rows[0][2])).toBe('ADMIN')
  })

  it('CSV buildé : séparateurs, échappement anti-injection', async () => {
    const csv = csvBuild(['a', 'b'], [['=CMD(1)', 'ok']])
    expect(csv.startsWith('a,b\r\n')).toBe(true)
    expect(csv).toContain("'=CMD(1)")
    // guillemets internes doublés
    expect(csvCell('say "hi"')).toContain('""')
    // retours ligne + virgules → cellule entourée de guillemets
    expect(csvCell('multi\nline, avec;points').startsWith('"')).toBe(true)
  })

  it('nom de fichier export horodaté', () => {
    expect(exportFileName('audit')).toMatch(/^audit-\d{8}-\d{6}\.csv$/)
  })

  it('filtre appliqué à l\u2019export', async () => {
    const { rows } = await exportAuditCsv({ action: 'SCOPE_VIOLATION' })
    expect(rows.length).toBe(10)
    expect(rows.every((r) => r[3] === 'SCOPE_VIOLATION')).toBe(true)
  })
})

describe('auditFacets', () => {
  it('actions distinctes avec count + entités + staff', async () => {
    const f = await auditFacets()
    const sv = f.actions.find((a) => a.action === 'SCOPE_VIOLATION')
    expect(sv?.count).toBe(10)
    expect(f.entities).toContain('Invoice')
    expect(f.entities).toContain('Client')
    expect(f.staff.length).toBe(2)
  })
})
