/**
 * COR-B — Tests sécurité preview-scope (Phase 3 Final).
 * Cible : /api/gestion/clients/[id]/preview/[section] — impersonation portail
 * read-only. Couvre : RBAC ADMIN/COMMERCIAL only, mutations → 403, section
 * inconnue → 404, client introuvable → 404, clientId forcé depuis le PATH
 * (jamais du body), AuditLog CLIENT_PREVIEW_ACCESS, rate limit 60/min, et
 * isolation : les données renvoyées ne contiennent que celles du client du path.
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

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { GESTION_COOKIE, PORTAIL_COOKIE, signAccessToken } from '@/lib/hpp-auth'
import { cleanupDb } from './cleanup'
import * as previewRoute from '@/app/api/gestion/clients/[id]/preview/[section]/route'

let admin: { id: string }
let commercial: { id: string }
let operations: { id: string }
let clientUser: { id: string }
let clientAId = ''
let clientBId = ''
let shipmentAId = ''
let shipmentBId = ''
let docAId = ''

function req(path: string): NextRequest {
  return new NextRequest(`http://localhost${path}`)
}

async function loginAs(u: { id: string; role: string; clientId?: string }, scope: 'PORTAIL' | 'GESTION') {
  const jwt = await signAccessToken({ sub: u.id, role: u.role, clientId: u.clientId, scope, ver: 0 })
  h.set(scope === 'PORTAIL' ? PORTAIL_COOKIE : GESTION_COOKIE, jwt)
}

function ctx(id: string, section: string) {
  return { params: Promise.resolve({ id, section }) }
}

beforeAll(async () => {
  await cleanupDb()
  const mk = async (role: string) => {
    const u = await db.user.create({
      data: {
        email: `prev-${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@test.hpph.net`,
        passwordHash: 'x-not-used-here',
        name: `PREV ${role}`,
        role,
      },
    })
    return u
  }
  admin = await mk('ADMIN')
  commercial = await mk('COMMERCIAL')
  operations = await mk('OPERATIONS')
  clientUser = await mk('CLIENT')

  const ca = await db.client.create({ data: { name: 'PREV Client A', status: 'ACTIVE', city: 'Kinshasa', country: 'RDC' } })
  const cb = await db.client.create({ data: { name: 'PREV Client B', status: 'ACTIVE', city: 'Lubumbashi', country: 'RDC' } })
  clientAId = ca.id
  clientBId = cb.id

  const sa = await db.shipment.create({
    data: { clientId: clientAId, number: 'EXP-PREV-0001', trackingId: 'TRK-PREV-0001', status: 'IN_TRANSIT', origin: 'Kinshasa', destination: 'Dubaï' },
    select: { id: true },
  })
  shipmentAId = sa.id
  const sb = await db.shipment.create({
    data: { clientId: clientBId, number: 'EXP-PREV-0002', trackingId: 'TRK-PREV-0002', status: 'COLLECTED', origin: 'Kinshasa', destination: 'Shanghai' },
    select: { id: true },
  })
  shipmentBId = sb.id
  const da = await db.document.create({
    data: { clientId: clientAId, docType: 'BL', title: 'BL A', path: '/uploads/a/bl.pdf', uuid: 'uuid-a', mimeType: 'application/pdf', sizeBytes: 1000, uploadedById: admin.id },
    select: { id: true },
  })
  docAId = da.id
})

afterEach(() => {
  h.clear()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('Preview — mutations explicitement interdites', () => {
  it.each(['POST', 'PATCH', 'DELETE', 'PUT'] as const)('%s → 403 lecture seule', async (verb) => {
    const handler = previewRoute[verb]
    const res = await handler()
    expect(res.status).toBe(403)
    const body = (await res.json()) as { error: string }
    expect(body.error).toBe('Lecture seule')
  })
})

describe('Preview — RBAC et paramètres', () => {
  it('sans session → 401', async () => {
    const res = await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/home`), ctx(clientAId, 'home'))
    expect(res.status).toBe(401)
  })

  it('CLIENT (cookie portail) → 401', async () => {
    await loginAs({ id: clientUser.id, role: 'CLIENT' }, 'PORTAIL')
    const res = await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/home`), ctx(clientAId, 'home'))
    expect(res.status).toBe(401)
  })

  it('OPERATIONS → 403 (impersonation réservée ADMIN/COMMERCIAL) + audit SCOPE_VIOLATION', async () => {
    await loginAs(operations, 'GESTION')
    const res = await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/home`), ctx(clientAId, 'home'))
    expect(res.status).toBe(403)
    const audit = await db.auditLog.findFirst({
      where: { action: 'SCOPE_VIOLATION', actorId: operations.id },
      orderBy: { createdAt: 'desc' },
    })
    expect(audit).not.toBeNull()
  })

  it('section inconnue → 404', async () => {
    await loginAs(admin, 'GESTION')
    const res = await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/unknown`), ctx(clientAId, 'unknown'))
    expect(res.status).toBe(404)
  })

  it('client introuvable → 404', async () => {
    await loginAs(admin, 'GESTION')
    const res = await previewRoute.GET(req('/api/gestion/clients/NOPE/preview/home'), ctx('NOPE', 'home'))
    expect(res.status).toBe(404)
  })
})

describe('Preview — ADMIN/COMMERCIAL ok + clientId forcé depuis le PATH', () => {
  it('ADMIN → 200, stats scoping sur le client du PATH uniquement', async () => {
    await loginAs(admin, 'GESTION')
    const res = await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/home`), ctx(clientAId, 'home'))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { client: { id: string; name: string }; stats: { shipments: number } }
    expect(body.client.id).toBe(clientAId)
    expect(body.client.name).toBe('PREV Client A')
    // A a 1 shipment (B a le sien — jamais compté ici)
    expect(body.stats.shipments).toBe(1)
  })

  it('COMMERCIAL → 200 (autorisé)', async () => {
    await loginAs(commercial, 'GESTION')
    const res = await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/home`), ctx(clientAId, 'home'))
    expect(res.status).toBe(200)
  })

  it('section shipments → uniquement les shipments du client du PATH (isolation)', async () => {
    await loginAs(admin, 'GESTION')
    const resA = await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/shipments`), ctx(clientAId, 'shipments'))
    const bodyA = (await resA.json()) as { items: { id: string }[] }
    expect(bodyA.items.map((i) => i.id)).toEqual([shipmentAId])

    const resB = await previewRoute.GET(req(`/api/gestion/clients/${clientBId}/preview/shipments`), ctx(clientBId, 'shipments'))
    const bodyB = (await resB.json()) as { items: { id: string }[] }
    expect(bodyB.items.map((i) => i.id)).toEqual([shipmentBId])
    // cross-check : B ne voit jamais le shipment de A
    expect(bodyB.items.map((i) => i.id)).not.toContain(shipmentAId)
  })

  it('section documents → documents non-internes du client du PATH', async () => {
    await loginAs(admin, 'GESTION')
    const res = await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/documents`), ctx(clientAId, 'documents'))
    const body = (await res.json()) as { items: { id: string }[] }
    expect(body.items.map((i) => i.id)).toContain(docAId)
    const resB = await previewRoute.GET(req(`/api/gestion/clients/${clientBId}/preview/documents`), ctx(clientBId, 'documents'))
    const bodyB = (await resB.json()) as { items: { id: string }[] }
    expect(bodyB.items).toHaveLength(0) // B n'a rien
  })

  it('AuditLog CLIENT_PREVIEW_ACCESS créé à chaque appel', async () => {
    await loginAs(admin, 'GESTION')
    await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/home`), ctx(clientAId, 'home'))
    const audit = await db.auditLog.findFirst({
      where: { actorId: admin.id, action: 'CLIENT_PREVIEW_ACCESS', entityId: clientAId },
      orderBy: { createdAt: 'desc' },
    })
    expect(audit).not.toBeNull()
    expect(audit!.entity).toBe('Client')
  })

  it('rate limit preview : 60/min par (user, ip) → 61e appel 429', async () => {
    // user dédié : bucket frais garanti (les tests précédents ont consommé ADMIN/COMMERCIAL)
    const rateAdmin = await db.user.create({
      data: {
        email: `prev-rate-${Math.random().toString(36).slice(2, 8)}@test.hpph.net`,
        passwordHash: 'x-not-used-here',
        name: 'PREV RATE',
        role: 'ADMIN',
      },
    })
    await loginAs(rateAdmin, 'GESTION')
    let lastStatus = 0
    let four29 = 0
    for (let i = 0; i < 61; i++) {
      const res = await previewRoute.GET(req(`/api/gestion/clients/${clientAId}/preview/home`), ctx(clientAId, 'home'))
      lastStatus = res.status
      if (res.status === 429) four29++
    }
    expect(lastStatus).toBe(429)
    expect(four29).toBeGreaterThanOrEqual(1)
  })
})
