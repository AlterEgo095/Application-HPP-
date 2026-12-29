/**
 * Phase 7.8 — coverage hpp-rbac (withAnySession) :
 * PORTAIL CLIENT valide → scope PORTAIL + clientId injecté ; staff via GESTION ;
 * JWT PORTAIL non-CLIENT (sans fallback GESTION) → 401 ; JWT GESTION role CLIENT → 401 ;
 * aucune session → 401. next/headers mocké (jar contrôlable, même pattern que rbac.test.ts).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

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

import { db } from '@/lib/db'
import { GESTION_COOKIE, PORTAIL_COOKIE, signAccessToken } from '@/lib/hpp-auth'
import { withAnySession } from '@/lib/hpp-rbac'
import { cleanupDb } from './cleanup'

let clientUserId = ''
let clientAId = ''
let adminId = ''
let staffClientId = ''

beforeAll(async () => {
  await cleanupDb()
  const sfx = Date.now().toString(36)
  const ca = await db.client.create({ data: { name: `AnyS Client A ${sfx}`, status: 'ACTIVE' } })
  clientAId = ca.id
  const cu = await db.user.create({
    data: { email: `anys-client-${sfx}@test.hpp`, passwordHash: 'x', name: 'AnyS Client', role: 'CLIENT', clientId: ca.id, isActive: true },
  })
  clientUserId = cu.id
  const sc = await db.client.create({ data: { name: `AnyS Staff Client ${sfx}`, status: 'ACTIVE' } })
  staffClientId = sc.id
  const admin = await db.user.create({
    data: { email: `anys-admin-${sfx}@test.hpp`, passwordHash: 'x', name: 'AnyS Admin', role: 'ADMIN', isActive: true },
  })
  adminId = admin.id
})

afterEach(() => {
  h.clear()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

async function loginAs(u: { id: string; role: string; clientId?: string }, scope: 'PORTAIL' | 'GESTION') {
  const jwt = await signAccessToken({ sub: u.id, role: u.role, clientId: u.clientId, scope, ver: 0 })
  h.set(scope === 'PORTAIL' ? PORTAIL_COOKIE : GESTION_COOKIE, jwt)
}

describe('withAnySession — endpoints partagés (Phase 7.8)', () => {
  it('aucune session → 401', async () => {
    const g = await withAnySession()
    expect(g.ok).toBe(false)
    if (!g.ok) {
      expect(g.res.status).toBe(401)
      const body = (await g.res.json()) as { error: string }
      expect(body.error).toBe('Authentification requise')
    }
  })

  it('PORTAIL CLIENT valide → ok, scope PORTAIL, clientId de session injecté', async () => {
    await loginAs({ id: clientUserId, role: 'CLIENT', clientId: clientAId }, 'PORTAIL')
    const g = await withAnySession()
    expect(g.ok).toBe(true)
    if (g.ok) {
      expect(g.session.scope).toBe('PORTAIL')
      expect(g.session.clientId).toBe(clientAId)
      expect(g.session.session.sub).toBe(clientUserId)
    }
  })

  it('JWT PORTAIL pour un rôle staff → pas de fallback silencieux (pas de session GESTION) → 401', async () => {
    await loginAs({ id: adminId, role: 'ADMIN' }, 'PORTAIL') // role ≠ CLIENT + pas de clientId
    const g = await withAnySession()
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(401)
  })

  it('JWT PORTAIL CLIENT sans clientId → 401', async () => {
    await loginAs({ id: clientUserId, role: 'CLIENT' }, 'PORTAIL') // sans clientId
    const g = await withAnySession()
    expect(g.ok).toBe(false)
  })

  it('GESTION staff (ADMIN) → ok, scope GESTION, pas de clientId forcé', async () => {
    await loginAs({ id: adminId, role: 'ADMIN' }, 'GESTION')
    const g = await withAnySession()
    expect(g.ok).toBe(true)
    if (g.ok) {
      expect(g.session.scope).toBe('GESTION')
      expect(g.session.session.role).toBe('ADMIN')
    }
  })

  it('JWT GESTION avec rôle CLIENT → refusé (pas un rôle staff) → 401', async () => {
    await loginAs({ id: clientUserId, role: 'CLIENT', clientId: staffClientId }, 'GESTION')
    const g = await withAnySession()
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(401)
  })

  it('PORTAIL prioritaire si les deux cookies présents', async () => {
    await loginAs({ id: clientUserId, role: 'CLIENT', clientId: clientAId }, 'PORTAIL')
    await loginAs({ id: adminId, role: 'ADMIN' }, 'GESTION')
    const g = await withAnySession()
    expect(g.ok).toBe(true)
    if (g.ok) expect(g.session.scope).toBe('PORTAIL')
  })
})
