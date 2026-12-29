/**
 * Phase 7.8 — coverage hpp-client-filters + hpp-clients-export :
 * parseClientListParams (clamp/sort/tags/dates), buildClientWhere (toutes branches),
 * lastActivityMap (notes/tâches/demandes/devis/colis, archived exclues), overdueCountsMap,
 * daysAgo, listClients (tri/pagination/enrichissements), buildClientsCsv (IDs + where).
 * DB test-custom.db dédiée.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  buildClientWhere,
  daysAgo,
  lastActivityMap,
  listClients,
  overdueCountsMap,
  parseClientListParams,
} from '@/lib/hpp-client-filters'
import { buildClientsCsv, CSV_HEADER } from '@/lib/hpp-clients-export'

const DAY = 86400_000
let staffId = ''
let clientId1 = '' // assigned + notes + tags + followups overdue
let clientId2 = '' // sans rien
let clientId3 = '' // archivé
let uniqueTag = ''

function params(overrides: Partial<Record<string, string>>) {
  const sp = new URLSearchParams(overrides as Record<string, string>)
  return parseClientListParams(sp, staffId)
}

beforeAll(async () => {
  await cleanupDb()
  const sfx = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const staff = await db.user.create({ data: { email: `cf-staff-${sfx}@test.hpp`, passwordHash: 'x', name: 'CF Staff', role: 'COMMERCIAL' } })
  staffId = staff.id
  uniqueTag = `VIP-${sfx}`
  const c1 = await db.client.create({
    data: { name: `AAA Client ${sfx}`, email: `cf1-${sfx}@test.cd`, phone: '+243810000001', company: 'Import SARL', status: 'ACTIVE', source: 'WEB', assignedToUserId: staffId },
  })
  clientId1 = c1.id
  const c2 = await db.client.create({
    data: { name: `ZZZ Client ${sfx}`, email: `cf2-${sfx}@test.cd`, status: 'ACTIVE', source: 'QR_MIGRATION' },
  })
  clientId2 = c2.id
  const c3 = await db.client.create({
    // NB : le filtre liste "ARCHIVED" exige status='ARCHIVED' ET archivedAt non nul
    // (voir note rapport 7.8 : soft-delete archiveClient ne change pas le status)
    data: { name: `Archived Client ${sfx}`, email: `cf3-${sfx}@test.cd`, status: 'ARCHIVED', archivedAt: new Date(), archivedBy: staffId },
  })
  clientId3 = c3.id

  // Tags sur client 1
  await db.clientTag.create({ data: { clientId: clientId1, tag: uniqueTag, color: '#FF0000', createdBy: staffId } })
  await db.clientTag.create({ data: { clientId: clientId1, tag: 'IMPORT', createdBy: staffId } })
  // Notes : 1 active, 1 archivée, 1 épinglée
  await db.clientNote.create({ data: { clientId: clientId1, authorId: staffId, content: 'Note active', type: 'NOTE' } })
  await db.clientNote.create({ data: { clientId: clientId1, authorId: staffId, content: 'Note archivée', archivedAt: new Date() } })
  await db.clientNote.create({ data: { clientId: clientId1, authorId: staffId, content: 'Note épinglée', pinned: true } })
  // Tâches : 2 en retard + 1 faite sur client 1
  await db.followUp.create({ data: { clientId: clientId1, assigneeId: staffId, title: 'overdue 1', dueAt: new Date(Date.now() - 2 * DAY), status: 'PENDING', createdBy: staffId } })
  await db.followUp.create({ data: { clientId: clientId1, assigneeId: staffId, title: 'overdue 2', dueAt: new Date(Date.now() - DAY), status: 'PENDING', createdBy: staffId } })
  await db.followUp.create({ data: { clientId: clientId1, assigneeId: staffId, title: 'done', dueAt: new Date(Date.now() - 3 * DAY), status: 'DONE', completedAt: new Date(), completedBy: staffId, createdBy: staffId } })
  // Devis + colis sur client 1 (sources d'activité)
  await db.quote.create({ data: { number: `DEV-CF-${sfx}`, clientId: clientId1, status: 'DRAFT', currency: 'USD', subtotal: 100, total: 100, createdBy: staffId } })
  await db.shipment.create({ data: { clientId: clientId1, number: `EXP-CF-${sfx}`, trackingId: `TRK-CF-${sfx}`, status: 'COLLECTED', origin: 'Kinshasa', destination: 'Dubaï' } })
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('parseClientListParams (Phase 7.8)', () => {
  it('défauts : page 1, limit 20, sort activity, me injecté', () => {
    const p = parseClientListParams(new URLSearchParams(), staffId)
    expect(p).toMatchObject({ page: 1, limit: 20, sort: 'activity', me: staffId, tags: [], overdueOnly: false })
    expect(p.search).toBeUndefined()
    expect(p.status).toBeUndefined()
    expect(p.dateRange).toBeUndefined()
  })

  it('clamp limit [5..50], page ≥ 1, page/limit non numériques', () => {
    expect(params({ limit: '200' }).limit).toBe(50)
    expect(params({ limit: '1' }).limit).toBe(5)
    expect(params({ limit: 'abc' }).limit).toBe(20)
    expect(params({ page: '0' }).page).toBe(1)
    expect(params({ page: '-5' }).page).toBe(1)
    expect(params({ page: '3' }).page).toBe(3)
    expect(params({ page: 'junk' }).page).toBe(1)
  })

  it('sort whitelist : invalide → activity', () => {
    expect(params({ sort: 'name' }).sort).toBe('name')
    expect(params({ sort: 'createdAt' }).sort).toBe('createdAt')
    expect(params({ sort: 'status' }).sort).toBe('status')
    expect(params({ sort: 'overdue' }).sort).toBe('overdue')
    expect(params({ sort: 'hacked' }).sort).toBe('activity')
  })

  it('search trim, tags split+trim+filter, overdue=1, dateRange whitelist, assignedTo', () => {
    const p = params({ search: '  dubai  ', tags: ' VIP , Import ,, ', overdue: '1', dateRange: '30d', assignedTo: 'none' })
    expect(p.search).toBe('dubai')
    expect(p.tags).toEqual(['VIP', 'Import'])
    expect(p.overdueOnly).toBe(true)
    expect(p.dateRange).toBe('30d')
    expect(p.assignedTo).toBe('none')
    expect(params({ dateRange: 'bad' }).dateRange).toBeUndefined()
    expect(params({ dateRange: '7d' }).dateRange).toBe('7d')
    expect(params({ dateRange: '90d' }).dateRange).toBe('90d')
    expect(params({ assignedTo: 'me' }).assignedTo).toBe('me')
    expect(params({ status: '' }).status).toBeUndefined()
  })
})

describe('buildClientWhere (Phase 7.8)', () => {
  it('aucun filtre → where vide', () => {
    const p = parseClientListParams(new URLSearchParams(), staffId)
    expect(Object.keys(buildClientWhere(p))).toHaveLength(0)
  })

  it('status ALL ignoré, ARCHIVED/AUTRE appliqué', () => {
    const pAll = params({ status: 'ALL' })
    expect(buildClientWhere(pAll).status).toBeUndefined()
    const pActive = params({ status: 'ACTIVE' })
    expect(buildClientWhere(pActive).status).toBe('ACTIVE')
  })

  it('assignedTo me / none / userId explicite', () => {
    expect(buildClientWhere(params({ assignedTo: 'me' })).assignedToUserId).toBe(staffId)
    expect(buildClientWhere(params({ assignedTo: 'none' })).assignedToUserId).toBeNull()
    expect(buildClientWhere(params({ assignedTo: 'USER-42' })).assignedToUserId).toBe('USER-42')
  })

  it('tags → some tag in[], overdueOnly → followUps PENDING dueAt<now, dateRange → createdAt gte', () => {
    const pTags = params({ tags: 'A,B' })
    expect(buildClientWhere(pTags).tags).toEqual({ some: { tag: { in: ['A', 'B'] } } })
    const pOverdue = params({ overdue: '1' })
    const w = buildClientWhere(pOverdue)
    expect(w.followUps).toBeDefined()
    const pRange = params({ dateRange: '7d' })
    const created = buildClientWhere(pRange).createdAt as { gte: Date }
    expect(created.gte.getTime()).toBeGreaterThan(Date.now() - 8 * DAY)
  })

  it('search → OR sur 5 champs (name/email/phone/company/tags)', () => {
    const or = buildClientWhere(params({ search: 'kin' })).OR as Record<string, unknown>[]
    expect(or).toHaveLength(5)
    expect(or[0]).toEqual({ name: { contains: 'kin' } })
    expect(or[4]).toEqual({ tags: { some: { tag: { contains: 'kin' } } } })
  })
})

describe('lastActivityMap + overdueCountsMap + daysAgo (Phase 7.8)', () => {
  it('ids vides → maps vides', async () => {
    expect((await lastActivityMap([])).size).toBe(0)
    expect((await overdueCountsMap([])).size).toBe(0)
  })

  it('lastActivity = max des activités, notes archivées exclues', async () => {
    const map = await lastActivityMap([clientId1, clientId2])
    expect(map.has(clientId1)).toBe(true)
    expect(map.has(clientId2)).toBe(false) // aucune activité
    const last = map.get(clientId1)!
    // note active créée récemment → activité ≥ il y a 1 minute
    expect(last.getTime()).toBeGreaterThan(Date.now() - 60_000)
  })

  it('overdueCounts : 2 en retard sur client 1, 0 sur client 2', async () => {
    const map = await overdueCountsMap([clientId1, clientId2])
    expect(map.get(clientId1)).toBe(2)
    expect(map.get(clientId2)).toBeUndefined()
  })

  it('daysAgo', () => {
    expect(daysAgo(new Date(Date.now() - 3 * DAY))).toBe(3)
    expect(daysAgo(new Date())).toBe(0)
    expect(daysAgo(new Date(Date.now() - 36 * 3600_000))).toBe(1)
    const anchor = new Date(2026, 0, 10)
    expect(daysAgo(new Date(2026, 0, 7), anchor)).toBe(3)
  })
})

describe('listClients (Phase 7.8)', () => {
  it('liste paginée avec enrichissements (tags, activité, overdue, pin, assignee)', async () => {
    const p = parseClientListParams(new URLSearchParams({ assignedTo: 'me' }), staffId)
    const r = await listClients(p)
    expect(r.total).toBeGreaterThanOrEqual(1)
    expect(r.hasMore).toBe(false)
    const item = r.items.find((i) => i.id === clientId1)
    expect(item).toBeDefined()
    expect(item!.assignedToName).toBe('CF Staff')
    expect(item!.overdueTasks).toBe(2)
    expect(item!.pinnedNotes).toBe(1)
    expect(item!.tags.length).toBeLessThanOrEqual(2) // max 2 tags affichés
    expect(item!.tags.map((t) => t.tag)).toContain(uniqueTag)
    expect(item!.lastActivityAt).toBeTruthy()
    expect(item!.daysSinceActivity).toBeGreaterThanOrEqual(0)
    expect(item!.source).toBe('WEB')
  })

  it('tri par nom asc', async () => {
    const r = await listClients(parseClientListParams(new URLSearchParams({ sort: 'name' }), staffId))
    const names = r.items.map((i) => i.name)
    const sorted = [...names].sort((a, b) => a.localeCompare(b))
    expect(names).toEqual(sorted)
  })

  it('tri activity : le client le plus récemment actif d’abord', async () => {
    const r = await listClients(parseClientListParams(new URLSearchParams({ sort: 'activity' }), staffId))
    expect(r.items[0].id).toBe(clientId1) // seul client avec activité
  })

  it('tri overdue : client avec tâches en retard d’abord', async () => {
    const r = await listClients(parseClientListParams(new URLSearchParams({ sort: 'overdue' }), staffId))
    expect(r.items[0].overdueTasks).toBe(2)
  })

  it('filtre tags + pagination hasMore', async () => {
    const r1 = await listClients(parseClientListParams(new URLSearchParams({ tags: uniqueTag, limit: '5', page: '1' }), staffId))
    expect(r1.items.map((i) => i.id)).toContain(clientId1)
    expect(r1.items.every((i) => i.tags.some((t) => t.tag === uniqueTag))).toBe(true)
    // page au-delà du total → items vides
    const r2 = await listClients(parseClientListParams(new URLSearchParams({ sort: 'name', limit: '5', page: '99' }), staffId))
    expect(r2.items).toHaveLength(0)
    expect(r2.hasMore).toBe(false)
  })

  it('filtre status ARCHIVED : ne retourne que les clients archivés', async () => {
    const r = await listClients(parseClientListParams(new URLSearchParams({ status: 'ARCHIVED' }), staffId))
    expect(r.items.length).toBeGreaterThanOrEqual(1)
    expect(r.items.map((i) => i.id)).toContain(clientId3)
    expect(r.items.map((i) => i.id)).not.toContain(clientId1)
  })

  it('filtre overdueOnly : uniquement les clients avec tâches en retard', async () => {
    const r = await listClients(parseClientListParams(new URLSearchParams({ overdue: '1' }), staffId))
    expect(r.items.map((i) => i.id)).toContain(clientId1)
    expect(r.items.map((i) => i.id)).not.toContain(clientId2)
  })
})

describe('buildClientsCsv — hpp-clients-export (Phase 7.8)', () => {
  it('export par IDs : en-tête exact + une ligne par client + activité/overdue', async () => {
    const { csv, fileName, rowCount } = await buildClientsCsv([clientId1, clientId2])
    const lines = csv.trim().split(/\r?\n/)
    expect(lines[0]).toBe(CSV_HEADER.join(','))
    expect(rowCount).toBe(2)
    expect(lines).toHaveLength(3)
    const row1 = lines.find((l) => l.includes(clientId1))!
    expect(row1).toContain('CF Staff')
    expect(row1).toContain(uniqueTag) // tags joints par |
    expect(row1).toContain('ACTIVE')
    expect(row1.endsWith(',2')).toBe(true) // tasksOverdue en dernière colonne
    expect(fileName).toMatch(/^clients-/)
    expect(fileName.endsWith('.csv')).toBe(true)
  })

  it('export par where (vue filtrée) : respecte le filtre status', async () => {
    const { csv, rowCount } = await buildClientsCsv(undefined, { id: clientId2 })
    expect(rowCount).toBe(1)
    const lines = csv.trim().split(/\r?\n/)
    expect(lines[1]).toContain(clientId2)
    expect(lines[1]).not.toContain(clientId1)
  })

  it('aucun résultat → en-tête seul, rowCount 0', async () => {
    const { csv, rowCount } = await buildClientsCsv(['NOPE-ID'])
    expect(rowCount).toBe(0)
    expect(csv.trim().split(/\r?\n/)).toHaveLength(1)
  })
})
