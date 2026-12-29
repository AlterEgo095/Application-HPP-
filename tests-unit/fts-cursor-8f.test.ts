/**
 * Phase 8F-3 — FTS5 (recherche clients, sanitization MATCH, fallback LIKE,
 * sync par triggers) + cursor pagination keyset (D-P8F-1 / D-P8F-2).
 * Prérequis : migration phase8F appliquée à db/test-custom.db
 * (scripts/apply-phase8F-migration.ts — clients_fts + triggers + lastActivityAt).
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { db } from '@/lib/db'
import {
  decodeClientCursor,
  encodeClientCursor,
  parseClientListParams,
  listClients,
  type ClientListParams,
} from '@/lib/hpp-client-filters'
import { ftsAvailable, sanitizeFtsQuery, searchClientsFTS } from '@/lib/hpp-fts'

const RUN = Date.now().toString(36)
const CURSOR_MARKER = `${RUN}cur` // lot dédié au test cursor (12 exactement)
const ACTOR_EMAIL = `fts-8f-${RUN}@hpph.net`
let actorId = ''
const createdClientIds: string[] = []

const BASE_PARAMS: Omit<ClientListParams, 'cursor' | 'page' | 'limit'> = {
  me: '',
  tags: [],
  overdueOnly: false,
  sort: 'activity',
}

beforeAll(async () => {
  const user = await db.user.create({ data: { email: ACTOR_EMAIL, passwordHash: 'x', name: 'Testeur FTS 8F', role: 'ADMIN' } })
  actorId = user.id
  // 12 clients — createdAt explicites décroissants → lastActivityAt = createdAt
  // (trigger client_8f_lastactivity_ins) → ordre keyset déterministe.
  for (let i = 0; i < 12; i++) {
    const c = await db.client.create({
      data: {
        name: `Cursor Client ${CURSOR_MARKER} ${String(i).padStart(2, '0')}`,
        email: `cursor${i}.${CURSOR_MARKER}@hpph.net`,
        createdAt: new Date(Date.now() - (i + 1) * 60_000),
      },
    })
    createdClientIds.push(c.id)
  }
})

afterAll(async () => {
  await db.customFieldValue.deleteMany({ where: { entityType: 'CLIENT', entityId: { in: createdClientIds } } })
  await db.client.deleteMany({ where: { id: { in: createdClientIds } } })
  await db.user.delete({ where: { id: actorId } }).catch(() => {})
})

describe('8F-3 — sanitizeFtsQuery (injection impossible)', () => {
  it('quote chaque terme + préfixe *', () => {
    expect(sanitizeFtsQuery('Marie Dupont')).toBe('"Marie"* "Dupont"*')
    expect(sanitizeFtsQuery('  marie  ')).toBe('"marie"*')
  })

  it('guillemets internes doublés', () => {
    expect(sanitizeFtsQuery('a"b')).toBe('"a""b"*')
  })

  it('injection FTS neutralisée : opérateurs deviennent des phrases', () => {
    const safe = sanitizeFtsQuery('test" OR 1=1')
    // chaque terme est quoté — aucune syntaxe d'opérateur ne subsiste hors phrases
    expect(safe).not.toMatch(/(^|\s)(AND|OR|NOT|NEAR)(\s|$)/)
    expect(safe.startsWith('"')).toBe(true)
  })

  it('termes sans alphanumérique (uniquement quotes/parenthèses) → drop', () => {
    expect(sanitizeFtsQuery('"" ( )')).toBe('')
    expect(sanitizeFtsQuery('***')).toBe('')
  })

  it('chaîne vide → requête vide', () => {
    expect(sanitizeFtsQuery('')).toBe('')
    expect(sanitizeFtsQuery('   ')).toBe('')
  })

  it('cap 8 termes', () => {
    const safe = sanitizeFtsQuery('a b c d e f g h i j k')
    expect(safe.split(' ')).toHaveLength(8)
  })
})

describe('8F-3 — searchClientsFTS (FTS5 + fallback LIKE)', () => {
  it('FTS5 disponible (migration appliquée à la DB de test)', async () => {
    expect(await ftsAvailable()).toBe(true)
  })

  it('recherche simple trouve le client + sync trigger INSERT', async () => {
    const c = await db.client.create({
      data: { name: `Marie FTS ${RUN}`, email: `marie.fts.${RUN}@hpph.net`, createdAt: new Date(Date.now() - 5000) },
    })
    createdClientIds.push(c.id)
    const r = await searchClientsFTS(`Marie FTS ${RUN}`)
    expect(r.source).toBe('fts5')
    expect(r.items.some((x) => x.id === c.id)).toBe(true)
  })

  it('accents rabotés : « Marie » trouve « Marié » (unicode61)', async () => {
    const c = await db.client.create({
      data: { name: `Marié Accent ${RUN}`, createdAt: new Date(Date.now() - 4000) },
    })
    createdClientIds.push(c.id)
    const r = await searchClientsFTS(`Marie Accent ${RUN}`)
    expect(r.items.some((x) => x.id === c.id)).toBe(true)
  })

  it('préfixe : « Cur » trouve « Cursor … »', async () => {
    const r = await searchClientsFTS(`Cursor Client ${RUN}`)
    expect(r.source).toBe('fts5')
    expect(r.items.length).toBeGreaterThanOrEqual(3)
  })

  it('injection FTS : pas de résultat dangereux, pas d’erreur (fallback si besoin)', async () => {
    const r = await searchClientsFTS('" OR 1=1 --')
    expect(r.items).toHaveLength(0)
    expect(['fts5', 'like']).toContain(r.source)
  })

  it('fallback LIKE : résultats cohérents (forceLike)', async () => {
    const r = await searchClientsFTS(`Cursor Client ${RUN}`, { forceLike: true })
    expect(r.source).toBe('like')
    expect(r.items.length).toBeGreaterThanOrEqual(3)
    expect(r.items.every((c) => c.name.includes(RUN))).toBe(true)
  })

  it('sync trigger UPDATE : ancien nom disparait, nouveau trouvé', async () => {
    const c = await db.client.create({
      data: { name: `Rename Avant ${RUN}`, createdAt: new Date(Date.now() - 3000) },
    })
    createdClientIds.push(c.id)
    await db.client.update({ where: { id: c.id }, data: { name: `Rename Apres ${RUN}` } })
    const before = await searchClientsFTS(`Rename Avant ${RUN}`)
    expect(before.items.some((x) => x.id === c.id)).toBe(false)
    const after = await searchClientsFTS(`Rename Apres ${RUN}`)
    expect(after.items.some((x) => x.id === c.id)).toBe(true)
  })

  it('sync trigger DELETE : client supprimé non trouvé', async () => {
    const c = await db.client.create({
      data: { name: `Delete FTS ${RUN}`, createdAt: new Date(Date.now() - 2000) },
    })
    const r1 = await searchClientsFTS(`Delete FTS ${RUN}`)
    expect(r1.items.some((x) => x.id === c.id)).toBe(true)
    await db.client.delete({ where: { id: c.id } })
    const r2 = await searchClientsFTS(`Delete FTS ${RUN}`)
    expect(r2.items.some((x) => x.id === c.id)).toBe(false)
  })

  it('requête vide → 0 résultat', async () => {
    const r = await searchClientsFTS('   ')
    expect(r.items).toHaveLength(0)
    expect(r.total).toBe(0)
  })

  it('archivés exclus par défaut', async () => {
    const c = await db.client.create({
      data: { name: `Archived FTS ${RUN}`, createdAt: new Date(Date.now() - 1500), archivedAt: new Date() },
    })
    createdClientIds.push(c.id)
    const r = await searchClientsFTS(`Archived FTS ${RUN}`)
    expect(r.items.some((x) => x.id === c.id)).toBe(false)
  })
})

describe('8F-3 — lastActivityAt (triggers)', () => {
  it('INSERT → lastActivityAt = createdAt (trigger ins)', async () => {
    const c = await db.client.create({
      data: { name: `Activity Ins ${RUN}`, createdAt: new Date(Date.now() - 120_000) },
    })
    createdClientIds.push(c.id)
    const row = await db.client.findUnique({ where: { id: c.id }, select: { lastActivityAt: true, createdAt: true } })
    expect(row?.lastActivityAt).not.toBeNull()
    expect(row?.lastActivityAt?.getTime()).toBe(row?.createdAt.getTime())
  })

  it('UPDATE client → lastActivityAt rafraîchi (trigger upd)', async () => {
    const c = await db.client.create({
      data: { name: `Activity Upd ${RUN}`, createdAt: new Date(Date.now() - 120_000) },
    })
    createdClientIds.push(c.id)
    const before = (await db.client.findUnique({ where: { id: c.id }, select: { lastActivityAt: true } }))?.lastActivityAt
    await new Promise((r) => setTimeout(r, 50))
    await db.client.update({ where: { id: c.id }, data: { company: `HPP ${RUN}` } })
    const after = (await db.client.findUnique({ where: { id: c.id }, select: { lastActivityAt: true } }))?.lastActivityAt
    expect(after?.getTime()).toBeGreaterThan(before?.getTime() ?? 0)
  })

  it('activité liée (ClientNote) → lastActivityAt du client rafraîchi (touch trigger)', async () => {
    const c = await db.client.create({
      data: { name: `Activity Note ${RUN}`, createdAt: new Date(Date.now() - 120_000) },
    })
    createdClientIds.push(c.id)
    const before = (await db.client.findUnique({ where: { id: c.id }, select: { lastActivityAt: true } }))?.lastActivityAt
    await new Promise((r) => setTimeout(r, 50))
    await db.clientNote.create({ data: { clientId: c.id, authorId: actorId, type: 'NOTE', content: 'note 8F touch' } })
    const after = (await db.client.findUnique({ where: { id: c.id }, select: { lastActivityAt: true } }))?.lastActivityAt
    expect(after?.getTime()).toBeGreaterThan(before?.getTime() ?? 0)
    await db.clientNote.deleteMany({ where: { clientId: c.id } })
  })
})

describe('8F-3 — cursor pagination (keyset stable, dual-mode)', () => {
  it('page mode inchangé (fallback offset, 0 régression)', async () => {
    const params = parseClientListParams(new URLSearchParams({ limit: '5', page: '1', search: RUN }), 'me')
    const r = await listClients(params)
    expect(r.items).toHaveLength(5)
    expect(r.total).toBeGreaterThanOrEqual(12)
    expect(r.hasMore).toBe(true)
    expect(r.nextCursor).toBeUndefined()
  })

  it('cursor : 3 pages (limit 5) → 12/12 sans doublon ni trou, ordre stable', async () => {
    const seen: string[] = []
    // cursor initial au-delà du max (now+1h) → la 1re page keyset = le haut de liste
    let cursor: string = encodeClientCursor(new Date(Date.now() + 3600_000), 'zzz')
    let pages = 0
    for (;;) {
      const sp = new URLSearchParams({ limit: '5', search: CURSOR_MARKER, cursor })
      const params = parseClientListParams(sp, 'me')
      const r = await listClients(params)
      expect(r.items.length).toBeLessThanOrEqual(5)
      seen.push(...r.items.map((i) => i.id))
      pages++
      if (!r.nextCursor) break
      cursor = r.nextCursor
      if (pages > 10) throw new Error('boucle cursor infinie')
    }
    expect(pages).toBe(3)
    expect(seen).toHaveLength(12)
    expect(new Set(seen).size).toBe(12) // aucun doublon
    const all = await db.client.findMany({ where: { name: { contains: CURSOR_MARKER } }, select: { id: true } })
    expect(new Set(all.map((c) => c.id))).toEqual(new Set(seen)) // aucun trou
  })

  it('ordre keyset : lastActivityAt DESC puis id DESC (déterministe)', async () => {
    const params = parseClientListParams(new URLSearchParams({ limit: '50', cursor: encodeClientCursor(new Date(Date.now() + 3600_000), 'zzz'), search: RUN }), 'me')
    const r = await listClients(params)
    const pairs = r.items.map((i) => i.lastActivityAt)
    for (let i = 1; i < pairs.length; i++) {
      expect(pairs[i - 1] >= pairs[i]).toBe(true)
    }
  })

  it('cursor invalide → fallback page mode (0 erreur)', async () => {
    const params = parseClientListParams(new URLSearchParams({ limit: '5', cursor: '!!!pas-un-cursor!!!', search: RUN }), 'me')
    const r = await listClients(params)
    expect(r.items).toHaveLength(5)
    expect(r.total).toBeGreaterThanOrEqual(12)
  })

  it('encode/decode roundtrip', () => {
    const at = new Date('2026-01-02T03:04:05.678Z')
    const token = encodeClientCursor(at, 'client-abc')
    expect(decodeClientCursor(token)).toEqual({ atMs: at.getTime(), id: 'client-abc' })
    expect(decodeClientCursor('%%%invalide%%%')).toBeNull()
  })
})
