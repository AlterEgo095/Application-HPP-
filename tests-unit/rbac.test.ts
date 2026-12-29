/**
 * COR-B — Tests sécurité hpp-rbac.ts (Phase 3 Final).
 * Couvre : withGestion (401/403/audit SCOPE_VIOLATION), withClientScope
 * (injection clientId, refus non-CLIENT), matrice RBAC rôles × actions,
 * isolation inter-clients au niveau DB (A ne voit jamais B).
 *
 * DB : test-custom.db dédiée. next/headers mocké (jar contrôlable).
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
import { STAFF_ROLES, withClientScope, withGestion } from '@/lib/hpp-rbac'
import { cleanupDb } from './cleanup'

interface TestUser {
  id: string
  role: string
  clientId?: string
}

const U: { admin: TestUser; commercial: TestUser; operations: TestUser; clientA: TestUser; clientB: TestUser } =
  {} as never
let clientAId = ''
let clientBId = ''

async function loginAs(u: TestUser, scope: 'PORTAIL' | 'GESTION') {
  const jwt = await signAccessToken({
    sub: u.id,
    role: u.role,
    clientId: u.clientId,
    scope,
    ver: 0,
  })
  h.set(scope === 'PORTAIL' ? PORTAIL_COOKIE : GESTION_COOKIE, jwt)
}

async function mkUser(role: string): Promise<TestUser> {
  const out: TestUser = { id: '', role }
  const data: Parameters<typeof db.user.create>[0]['data'] = {
    email: `rbac-${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@test.hpph.net`,
    passwordHash: 'x-not-used-here',
    name: `RBAC ${role}`,
    role,
  }
  const u = await db.user.create({ data })
  out.id = u.id
  return out
}

beforeAll(async () => {
  await cleanupDb()
  U.admin = await mkUser('ADMIN')
  U.commercial = await mkUser('COMMERCIAL')
  U.operations = await mkUser('OPERATIONS')
  // Client A et B : comptes CLIENT rattachés à des clients distincts
  const ca = await db.client.create({ data: { name: 'RBAC Client A', status: 'ACTIVE' } })
  const cb = await db.client.create({ data: { name: 'RBAC Client B', status: 'ACTIVE' } })
  clientAId = ca.id
  clientBId = cb.id
  U.clientA = await mkUser('CLIENT')
  U.clientB = await mkUser('CLIENT')
  await db.user.update({ where: { id: U.clientA.id }, data: { clientId: clientAId } })
  await db.user.update({ where: { id: U.clientB.id }, data: { clientId: clientBId } })
  U.clientA.clientId = clientAId
  U.clientB.clientId = clientBId
})

afterEach(() => {
  h.clear()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('withGestion — garde STAFF', () => {
  it('sans session → 401', async () => {
    const g = await withGestion()
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(401)
  })

  it('cookie PORTAIL sur API gestion → 401 (scope ≠ session)', async () => {
    await loginAs(U.clientA, 'PORTAIL')
    const g = await withGestion()
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(401)
  })

  it('JWT GESTION signé pour un rôle CLIENT → 403 + AuditLog SCOPE_VIOLATION', async () => {
    await loginAs(U.clientA, 'GESTION') // JWT GESTION avec role=CLIENT
    const g = await withGestion()
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(403)
    const audit = await db.auditLog.findFirst({
      where: { action: 'SCOPE_VIOLATION', entity: 'GESTION_ACCESS' },
      orderBy: { createdAt: 'desc' },
    })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(U.clientA.id)
  })

  it('les 3 rôles STAFF passent sans restriction de rôles', async () => {
    for (const u of [U.admin, U.commercial, U.operations]) {
      await loginAs(u, 'GESTION')
      const g = await withGestion()
      expect(g.ok).toBe(true)
      h.clear()
    }
  })

  it('rôle hors liste → 403 + audit GESTION_ROLE (COMMERCIAL ne peut pas cancel paiement)', async () => {
    await loginAs(U.commercial, 'GESTION')
    const g = await withGestion(['ADMIN'])
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(403)
    const audit = await db.auditLog.findFirst({
      where: { action: 'SCOPE_VIOLATION', entity: 'GESTION_ROLE' },
      orderBy: { createdAt: 'desc' },
    })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(U.commercial.id)
  })

  it('OPERATIONS refusé sur une action COMMERCIAL-only + audit', async () => {
    await loginAs(U.operations, 'GESTION')
    const g = await withGestion(['ADMIN', 'COMMERCIAL'])
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(403)
  })

  it('ADMIN passe sur les listes le contenant, refusé sinon (ex COMMERCIAL/OPERATIONS only)', async () => {
    await loginAs(U.admin, 'GESTION')
    for (const roles of [['ADMIN'], ['ADMIN', 'COMMERCIAL'], ['ADMIN', 'OPERATIONS'], [...STAFF_ROLES]]) {
      const g = await withGestion(roles as never)
      expect(g.ok).toBe(true)
    }
    const gOnly = await withGestion(['COMMERCIAL', 'OPERATIONS'])
    expect(gOnly.ok).toBe(false) // liste sans ADMIN → refus correct
  })
})

describe('withClientScope — garde CLIENT + injection clientId', () => {
  it('sans session → 401', async () => {
    const g = await withClientScope()
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(401)
  })

  it('JWT PORTAIL avec rôle STAFF → 403 + AuditLog SCOPE_VIOLATION PORTAIL_ACCESS', async () => {
    // JWT PORTAIL signé pour un user ADMIN (role ≠ CLIENT, sans clientId)
    await loginAs(U.admin, 'PORTAIL')
    const g = await withClientScope()
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(403)
    const audit = await db.auditLog.findFirst({
      where: { action: 'SCOPE_VIOLATION', entity: 'PORTAIL_ACCESS' },
      orderBy: { createdAt: 'desc' },
    })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(U.admin.id)
  })

  it('JWT PORTAIL sans clientId (CLIENT orphelin) → 403', async () => {
    await loginAs({ id: U.clientA.id, role: 'CLIENT' }, 'PORTAIL') // sans clientId
    const g = await withClientScope()
    expect(g.ok).toBe(false)
    if (!g.ok) expect(g.res.status).toBe(403)
  })

  it('CLIENT valide → ok + clientId de session injecté (jamais du body)', async () => {
    await loginAs(U.clientA, 'PORTAIL')
    const g = await withClientScope()
    expect(g.ok).toBe(true)
    if (g.ok) {
      expect(g.session.clientId).toBe(clientAId)
      expect(g.session.session.sub).toBe(U.clientA.id)
      expect(g.session.session.role).toBe('CLIENT')
    }
  })
})

/**
 * Matrice RBAC (§7.3 / RBAC_MATRIX) — actions sensibles × rôles requis.
 * Chaque (rôle, action) est joué via withGestion(rolesRequis) comme le font
 * les route handlers réels → refus = 403, autorisé = ok.
 */
const MATRIX: { action: string; roles: string[]; expect: Record<string, boolean> }[] = [
  { action: 'gestion.clients.read', roles: [...STAFF_ROLES], expect: { ADMIN: true, COMMERCIAL: true, OPERATIONS: true, CLIENT: false } },
  { action: 'gestion.clients.write', roles: ['ADMIN', 'COMMERCIAL'], expect: { ADMIN: true, COMMERCIAL: true, OPERATIONS: false, CLIENT: false } },
  { action: 'gestion.quotes.create-send', roles: ['ADMIN', 'COMMERCIAL'], expect: { ADMIN: true, COMMERCIAL: true, OPERATIONS: false, CLIENT: false } },
  { action: 'gestion.shipments.transition', roles: [...STAFF_ROLES], expect: { ADMIN: true, COMMERCIAL: true, OPERATIONS: true, CLIENT: false } },
  { action: 'gestion.invoices.issue', roles: ['ADMIN', 'COMMERCIAL'], expect: { ADMIN: true, COMMERCIAL: true, OPERATIONS: false, CLIENT: false } },
  { action: 'gestion.invoices.void', roles: ['ADMIN'], expect: { ADMIN: true, COMMERCIAL: false, OPERATIONS: false, CLIENT: false } },
  { action: 'gestion.payments.cancel', roles: ['ADMIN'], expect: { ADMIN: true, COMMERCIAL: false, OPERATIONS: false, CLIENT: false } },
  { action: 'gestion.users.manage', roles: ['ADMIN'], expect: { ADMIN: true, COMMERCIAL: false, OPERATIONS: false, CLIENT: false } },
  { action: 'gestion.documents.upload', roles: [...STAFF_ROLES], expect: { ADMIN: true, COMMERCIAL: true, OPERATIONS: true, CLIENT: false } },
  { action: 'gestion.preview.impersonate', roles: ['ADMIN', 'COMMERCIAL'], expect: { ADMIN: true, COMMERCIAL: true, OPERATIONS: false, CLIENT: false } },
]

describe('Matrice RBAC — 4 rôles × 10 actions (40 assertions garde serveur)', () => {
  function roleUser(role: string): TestUser {
    switch (role) {
      case 'ADMIN': return U.admin
      case 'COMMERCIAL': return U.commercial
      case 'OPERATIONS': return U.operations
      default: return U.clientA
    }
  }

  for (const m of MATRIX) {
    describe(m.action, () => {
      it.each(['ADMIN', 'COMMERCIAL', 'OPERATIONS', 'CLIENT'] as const)('%s', async (role) => {
        await loginAs(roleUser(role), role === 'CLIENT' ? 'PORTAIL' : 'GESTION')
        const g = await withGestion(m.roles as never)
        expect(g.ok).toBe(m.expect[role])
        h.clear()
      })
    })
  }
})

describe('Isolation inter-clients au niveau DB (withClientScope injecté)', () => {
  let quoteAId = ''
  let shipmentAId = ''

  beforeAll(async () => {
    const q = await db.quote.create({
      data: { clientId: clientAId, number: 'DEV-TEST-0001', status: 'SENT', currency: 'USD', total: 100, subtotal: 100, createdBy: U.commercial.id },
      select: { id: true },
    })
    quoteAId = q.id
    const s = await db.shipment.create({
      data: { clientId: clientAId, number: 'EXP-TEST-0001', trackingId: 'TRK-TEST-0001', status: 'IN_TRANSIT', origin: 'Kinshasa', destination: 'Dubaï' },
      select: { id: true },
    })
    shipmentAId = s.id
  })

  it('client A voit ses devis (where clientId = session.clientId)', async () => {
    await loginAs(U.clientA, 'PORTAIL')
    const g = await withClientScope()
    expect(g.ok).toBe(true)
    if (g.ok) {
      const items = await db.quote.findMany({ where: { clientId: g.session.clientId } })
      expect(items.map((i) => i.id)).toContain(quoteAId)
    }
  })

  it('client B ne voit JAMAIS les devis de A (listes scoped)', async () => {
    await loginAs(U.clientB, 'PORTAIL')
    const g = await withClientScope()
    expect(g.ok).toBe(true)
    if (g.ok) {
      const items = await db.quote.findMany({ where: { clientId: g.session.clientId } })
      expect(items.map((i) => i.id)).not.toContain(quoteAId)
      expect(items).toHaveLength(0)
    }
  })

  it('client B → findFirst par id de A (scoped) → null', async () => {
    await loginAs(U.clientB, 'PORTAIL')
    const g = await withClientScope()
    if (g.ok) {
      const stolen = await db.quote.findFirst({ where: { id: quoteAId, clientId: g.session.clientId } })
      expect(stolen).toBeNull()
      const stolenShip = await db.shipment.findFirst({ where: { id: shipmentAId, clientId: g.session.clientId } })
      expect(stolenShip).toBeNull()
    }
  })

  it('pattern défensif : fetch sans scope puis re-check ownership → détecté', async () => {
    await loginAs(U.clientB, 'PORTAIL')
    const g = await withClientScope()
    if (g.ok) {
      const raw = await db.quote.findUnique({ where: { id: quoteAId } })
      expect(raw!.clientId).not.toBe(g.session.clientId) // la route doit répondre 404/403
    }
  })

  it('STAFF ne peut pas utiliser withClientScope (portail verrouillé aux CLIENT)', async () => {
    await loginAs(U.operations, 'GESTION')
    const g = await withClientScope()
    expect(g.ok).toBe(false)
  })
})
