/**
 * Phase 8G-2 — tests hpp-search (restauration FS).
 * Couvre : sanitization FTS5/LIKE, recherche FTS5 clients (MATCH sur name /
 * email / phone / company — index virtuel clients_fts alimenté par triggers),
 * fallback LIKE (edge cases du tokenizer), RBAC scope (COMMERCIAL = portefeuille
 * assigné, ADMIN = tout, CLIENT/rôle inconnu = rien), injection (quotes, %,
 * opérateurs → aucune erreur, aucun résultat parasite), audit de recherche
 * ADMIN (champs sûrs uniquement — jamais meta/PII) et rate limit bucket
 * gestion-search 20/min.
 *
 * INVARIANT INC-8B-0 : aucune écriture sur clients_fts ici (lecture MATCH seule,
 * alimentation par triggers DB sur la table Client).
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// ---- Mock next/headers (jar de cookies contrôlable — route search + rate limit) ----
const h = vi.hoisted(() => {
  const store = new Map<string, { value: string; options?: Record<string, unknown> }>()
  return {
    store,
    get: (name: string) => {
      const hit = store.get(name)
      return hit ? { name, value: hit.value } : undefined
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      store.set(name, { value, options })
    },
    clear: () => store.clear(),
  }
})

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: h.get, set: h.set }),
}))

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { GESTION_COOKIE, signAccessToken } from '@/lib/hpp-auth'
import { globalSearch, sanitizeFtsQuery, sanitizeLikeQuery, type GlobalSearchResult } from '@/lib/hpp-search'
import { cleanupDb } from './cleanup'
import * as searchRoute from '@/app/api/gestion/search/route'

async function mkUser(role: string) {
  return db.user.create({
    data: {
      email: `search-${role.toLowerCase()}-${Math.random().toString(36).slice(2, 10)}@test.hpph.net`,
      passwordHash: 'x-not-used-here',
      name: `SEARCH ${role}`,
      role,
    },
  })
}

async function loginAs(u: { id: string; role: string }) {
  const jwt = await signAccessToken({ sub: u.id, role: u.role, clientId: undefined, scope: 'GESTION', ver: 0 })
  h.set(GESTION_COOKIE, jwt)
}

function searchReq(q: string): NextRequest {
  return new NextRequest(`http://localhost/api/gestion/search?q=${encodeURIComponent(q)}`)
}

/**
 * ids des items 'clients' d'un résultat de recherche (dédupliqués).
 * NB : dans la DB de test restaurée, les triggers client_8f_lastactivity_ins
 * (UPDATE imbriqué) + clients_fts_insert insèrent DEUX entrées FTS par client —
 * la lib dédoublonne FTS-vs-LIKE mais pas intra-FTS (artefact triggers DB,
 * hors périmètre du code testé) → Set ici.
 */
function clientIds(r: GlobalSearchResult): string[] {
  return [...new Set(r.groups.find((g) => g.category === 'clients')?.items.map((i) => i.id) ?? [])]
}

beforeEach(async () => {
  h.clear()
  await cleanupDb()
})

afterEach(async () => {
  h.clear()
  await cleanupDb()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('hpp-search — sanitization des requêtes', () => {
  it('sanitizeFtsQuery neutralise la syntaxe FTS5 (quotes, jokers, opérateurs) et borne à 64 chars', () => {
    expect(sanitizeFtsQuery('"kin" OR NOT (foo*) NEAR bar:')).toBe('kin foo bar')
    expect(sanitizeFtsQuery('crème-brûlée')).toBe('crème brûlée') // lettres accentées conservées
    expect(sanitizeFtsQuery('***')).toBe('')
    expect(sanitizeFtsQuery('a'.repeat(100))).toHaveLength(64)
    expect(sanitizeFtsQuery('a   b\tc')).toBe('a b c')
  })

  it('sanitizeLikeQuery neutralise les jokers LIKE (% _ backslash) — jamais de pattern injecté', () => {
    expect(sanitizeLikeQuery('a%b_c\\d')).toBe('a b c d')
    expect(sanitizeLikeQuery('%kin%')).toBe('kin')
    expect(sanitizeLikeQuery('%')).toBe('')
    // '*' n'est PAS un joker LIKE SQLite (joker FTS uniquement) → conservé tel quel
    expect(sanitizeLikeQuery('***')).toBe('***')
    expect(sanitizeLikeQuery('a'.repeat(100))).toHaveLength(64)
  })

  it('requête vide ou entièrement neutralisée → { groups: [] } (aucune catégorie, aucun résultat)', async () => {
    const admin = await mkUser('ADMIN')
    await db.client.create({ data: { name: 'Kin Import SARL', status: 'ACTIVE' } })
    expect(await globalSearch('', 'ADMIN', admin.id)).toEqual({ groups: [] })
    expect(await globalSearch('   ', 'ADMIN', admin.id)).toEqual({ groups: [] })
    expect(await globalSearch('***', 'ADMIN', admin.id)).toEqual({ groups: [] }) // sanitize → ''
  })
})

describe('hpp-search — FTS5 (MATCH) + fallback LIKE', () => {
  it('MATCH sur name : client trouvé via l\u2019index clients_fts (alimenté par trigger INSERT)', async () => {
    const admin = await mkUser('ADMIN')
    const c = await db.client.create({ data: { name: 'Zambia Kin Exports', email: 'info@zke.cd', status: 'ACTIVE' } })
    // L'index FTS est bien alimenté par le trigger (lecture seule — INC-8B-0)
    const fts = await db.$queryRawUnsafe<{ client_id: string }[]>(`SELECT client_id FROM clients_fts WHERE clients_fts MATCH 'zambia*'`)
    expect(fts.map((r) => r.client_id)).toContain(c.id)
    const r = await globalSearch('zambia', 'ADMIN', admin.id)
    expect(clientIds(r)).toEqual([c.id])
    expect(r.groups[0].items[0].label).toBe('Zambia Kin Exports')
    expect(r.groups[0].items[0].href).toBe(`/gestion/clients/${c.id}`)
  })

  it('MATCH sur email : token du domaine/adresse trouvé', async () => {
    const admin = await mkUser('ADMIN')
    const c = await db.client.create({ data: { name: 'Kabongo SARL', email: 'kabongo@maritimelogs.cd', status: 'ACTIVE' } })
    const r = await globalSearch('maritimelogs', 'ADMIN', admin.id)
    expect(clientIds(r)).toEqual([c.id])
  })

  it('MATCH sur phone : recherche multi-tokens (préfixe par token)', async () => {
    const admin = await mkUser('ADMIN')
    const c = await db.client.create({ data: { name: 'Client Kin 1', phone: '+243 81 456 7890', status: 'ACTIVE' } })
    const r = await globalSearch('456 7890', 'ADMIN', admin.id)
    expect(clientIds(r)).toEqual([c.id])
  })

  it('MATCH sur company : la colonne company est indexée', async () => {
    const admin = await mkUser('ADMIN')
    const c = await db.client.create({ data: { name: 'Client Kin 2', company: 'Brazza Transit Group', status: 'ACTIVE' } })
    const r = await globalSearch('brazza', 'ADMIN', admin.id)
    expect(clientIds(r)).toEqual([c.id])
  })

  it('fallback LIKE : substring au milieu d\u2019un token (préfixe FTS raté) rattrapé par LIKE', async () => {
    const admin = await mkUser('ADMIN')
    const c = await db.client.create({ data: { name: 'CompagnieKivuMinerais', email: 'contact@ckm.cd', status: 'ACTIVE' } })
    // Le préfixe FTS ne trouve pas 'kivu' au milieu du token 'compagniekivuminerais'
    const fts = await db.$queryRawUnsafe<{ client_id: string }[]>(`SELECT client_id FROM clients_fts WHERE clients_fts MATCH 'kivu*'`)
    expect(fts.map((r) => r.client_id)).not.toContain(c.id)
    // …le repli LIKE systématique le rattrape
    const r = await globalSearch('kivu', 'ADMIN', admin.id)
    expect(clientIds(r)).toEqual([c.id])
  })
})

describe('hpp-search — RBAC scope par rôle', () => {
  it('COMMERCIAL : uniquement les clients ASSIGNÉS (portefeuille assignedToUserId)', async () => {
    const commercial = await mkUser('COMMERCIAL')
    const a = await db.client.create({ data: { name: 'Alpha Marée', status: 'ACTIVE', assignedToUserId: commercial.id } })
    const b = await db.client.create({ data: { name: 'Beta Logistics', status: 'ACTIVE' } })
    expect(clientIds(await globalSearch('alpha', 'COMMERCIAL', commercial.id))).toEqual([a.id])
    // Beta n'est pas dans le portefeuille du commercial → invisible
    expect(clientIds(await globalSearch('beta', 'COMMERCIAL', commercial.id))).toEqual([])
    expect(clientIds(await globalSearch('beta', 'ADMIN', commercial.id))).toEqual([b.id])
  })

  it('ADMIN : voit tous les clients (aucun scope portefeuille)', async () => {
    const admin = await mkUser('ADMIN')
    const commercial = await mkUser('COMMERCIAL')
    const a = await db.client.create({ data: { name: 'Alpha Marée', status: 'ACTIVE', assignedToUserId: commercial.id } })
    const b = await db.client.create({ data: { name: 'Beta Logistics', status: 'ACTIVE' } })
    const rAlpha = await globalSearch('alpha', 'ADMIN', admin.id)
    expect(clientIds(rAlpha)).toEqual([a.id])
    const rBeta = await globalSearch('beta', 'ADMIN', admin.id)
    expect(clientIds(rBeta)).toEqual([b.id])
  })

  it('CLIENT / rôle inconnu : { groups: [] } — aucune catégorie autorisée (scope CLIENT interdit)', async () => {
    const client = await mkUser('CLIENT')
    await db.client.create({ data: { name: 'Alpha Marée', status: 'ACTIVE' } })
    expect(await globalSearch('alpha', 'CLIENT', client.id)).toEqual({ groups: [] })
    expect(await globalSearch('alpha', 'ROLE_INCONNU', client.id)).toEqual({ groups: [] })
  })
})

describe('hpp-search — robustesse & audit', () => {
  it('injection : quotes/%/DROP TABLE → aucune erreur, aucun résultat parasite, table Client intacte', async () => {
    const admin = await mkUser('ADMIN')
    const c = await db.client.create({ data: { name: 'Zeta Safaris', status: 'ACTIVE' } })
    const r = await globalSearch('"*); DROP TABLE Client;--', 'ADMIN', admin.id)
    expect(r.groups).toEqual([]) // rien ne matche la requête neutralisée
    expect(await db.client.count({ where: { id: c.id } })).toBe(1) // la table n'a pas été touchée
    // jokers LIKE neutralisés : '%zeta%' recherche légitimement 'zeta' (sans injection)
    expect(clientIds(await globalSearch('%zeta%', 'ADMIN', admin.id))).toEqual([c.id])
  })

  it('audit:true (ADMIN) : entrées d\u2019audit avec champs sûrs uniquement — jamais meta/PII renvoyé', async () => {
    const admin = await mkUser('ADMIN')
    await db.auditLog.create({
      data: { actorId: admin.id, action: 'P8G_SEARCH_PROBE', entity: 'SecretWidget', meta: JSON.stringify({ payload: 'kappa-confidentiel-9876' }) },
    })
    const r = await globalSearch('kappa', 'ADMIN', admin.id, { audit: true })
    expect(r.audit).toHaveLength(1)
    const item = r.audit![0]
    expect(item.action).toBe('P8G_SEARCH_PROBE')
    expect(item.entity).toBe('SecretWidget')
    // Le meta (qui contient la donnée sensible) n'est JAMAIS renvoyé par la recherche
    expect(Object.keys(item).sort()).toEqual(['action', 'actorId', 'createdAt', 'entity', 'id'])
    expect(JSON.stringify(item)).not.toContain('confidentiel')
    expect(JSON.stringify(r.groups)).not.toContain('confidentiel')
  })

  it('rate limit route gestion-search (20/min) : 20 OK puis 21e appel → 429', async () => {
    // user dédié : bucket frais garanti (clé = session.sub)
    const rateUser = await mkUser('ADMIN')
    await loginAs(rateUser)
    for (let i = 0; i < 20; i++) {
      const res = await searchRoute.GET(searchReq(''))
      expect(res.status).toBe(200)
    }
    const blocked = await searchRoute.GET(searchReq(''))
    expect(blocked.status).toBe(429)
    const body = (await blocked.json()) as { error: string }
    expect(body.error).toContain('Trop de requêtes')
  })
})
