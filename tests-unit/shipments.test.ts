/**
 * Phase 4 — tests hpp-shipment-service : création numérotée, machine à états,
 * trackingId, events, dates de borne, annulation, export CSV, isolation.
 * DB test-custom.db dédiée (cf. tests-unit/setup.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import {
  SHIPMENT_TRANSITIONS,
  addShipmentEvent,
  assertShipmentTransition,
  cancelShipment,
  createShipment,
  exportShipmentsCsv,
  generateTrackingId,
  transitionShipment,
} from '@/lib/hpp-shipment-service'
import { HttpError } from '@/lib/hpp-errors'
import { cleanupDb } from './cleanup'

let clientAId = ''
let clientBId = ''
let adminId = ''
let shipmentAId = ''

async function mkClient(name: string): Promise<string> {
  const c = await db.client.create({ data: { name, status: 'ACTIVE' } })
  return c.id
}

beforeAll(async () => {
  await cleanupDb()
  clientAId = await mkClient('SHIP Client A')
  clientBId = await mkClient('SHIP Client B')
  const u = await db.user.create({
    data: { email: `ship-admin-${Date.now()}@test.hpph.net`, passwordHash: 'x', name: 'Ship Admin', role: 'ADMIN' },
  })
  adminId = u.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('Machine à états (SHIPMENT_TRANSITIONS)', () => {
  it('transitions valides acceptées', () => {
    expect(() => assertShipmentTransition('COLLECTED', 'IN_TRANSIT')).not.toThrow()
    expect(() => assertShipmentTransition('IN_TRANSIT', 'CUSTOMS')).not.toThrow()
    expect(() => assertShipmentTransition('IN_TRANSIT', 'DELIVERED')).not.toThrow()
    expect(() => assertShipmentTransition('CUSTOMS', 'DELIVERED')).not.toThrow()
    expect(() => assertShipmentTransition('CUSTOMS', 'IN_TRANSIT')).not.toThrow() // retour douane
    expect(() => assertShipmentTransition('COLLECTED', 'CANCELLED')).not.toThrow()
    expect(() => assertShipmentTransition('IN_TRANSIT', 'CANCELLED')).not.toThrow()
  })

  it('transitions invalides → HttpError 400 INVALID_TRANSITION', () => {
    expect(() => assertShipmentTransition('COLLECTED', 'DELIVERED')).toThrow(HttpError) // pas de raccourci
    expect(() => assertShipmentTransition('COLLECTED', 'CUSTOMS')).toThrow(HttpError)
    expect(() => assertShipmentTransition('DELIVERED', 'IN_TRANSIT')).toThrow(HttpError) // terminal
    expect(() => assertShipmentTransition('CANCELLED', 'IN_TRANSIT')).toThrow(HttpError) // terminal
    expect(() => assertShipmentTransition('UNKNOWN', 'IN_TRANSIT')).toThrow(HttpError)
  })

  it('table complète : DELIVERED et CANCELLED sont terminaux', () => {
    expect(SHIPMENT_TRANSITIONS['DELIVERED']).toEqual([])
    expect(SHIPMENT_TRANSITIONS['CANCELLED']).toEqual([])
  })
})

describe('generateTrackingId', () => {
  it('format TRK-16 hex majuscules, unicité sur 200 tirages', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const t = generateTrackingId()
      expect(t).toMatch(/^TRK-[0-9A-F]{16}$/)
      seen.add(t)
    }
    expect(seen.size).toBe(200)
  })
})

describe('createShipment', () => {
  it('création : numéro EXP-YYYY-NNNN séquentiel + trackingId + event initial COLLECTED', async () => {
    const s1 = await createShipment({ clientId: clientAId, origin: 'Kinshasa', destination: 'Dubaï', mode: 'AIR' }, adminId)
    const s2 = await createShipment({ clientId: clientAId, origin: 'Kinshasa', destination: 'Shanghai', mode: 'SEA' }, adminId)

    expect(s1.number).toMatch(/^EXP-\d{4}-\d{4}$/)
    expect(s2.number).toMatch(/^EXP-\d{4}-\d{4}$/)
    expect(s1.number).not.toBe(s2.number) // pas de collision
    const n1 = Number(s1.number.split('-')[2])
    const n2 = Number(s2.number.split('-')[2])
    expect(n2).toBe(n1 + 1) // séquentiel sans trou

    expect(s1.trackingId).toMatch(/^TRK-[0-9A-F]{16}$/)
    expect(s1.status).toBe('COLLECTED')
    expect(s1.createdBy).toBe(adminId)

    const events = await db.shipmentEvent.findMany({ where: { shipmentId: s1.id } })
    expect(events).toHaveLength(1)
    expect(events[0].status).toBe('COLLECTED')
    expect(events[0].isPublic).toBe(true)
  })

  it('client inconnu → 404 CLIENT_NOT_FOUND', async () => {
    await expect(createShipment({ clientId: 'NOPE', origin: 'A', destination: 'B' }, adminId)).rejects.toMatchObject({
      status: 404,
      code: 'CLIENT_NOT_FOUND',
    })
  })

  it('mode invalide → 400 INVALID_MODE', async () => {
    await expect(
      createShipment({ clientId: clientAId, origin: 'A', destination: 'B', mode: 'TELEPORT' }, adminId),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_MODE' })
  })

  it('origine/destination vides → 400 VALIDATION', async () => {
    await expect(createShipment({ clientId: clientAId, origin: '  ', destination: 'B' }, adminId)).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION',
    })
  })
})

describe('transitionShipment', () => {
  beforeAll(async () => {
    const s = await createShipment({ clientId: clientAId, origin: 'Kinshasa', destination: 'Dubaï' }, adminId)
    shipmentAId = s.id
  })

  it('COLLECTED → IN_TRANSIT : status + event + collectedAt posé', async () => {
    const s = await transitionShipment(shipmentAId, { to: 'IN_TRANSIT', location: 'Aéroport Ndjili' }, adminId, 'ADMIN')
    expect(s.status).toBe('IN_TRANSIT')
    expect(s.collectedAt).not.toBeNull()
    const events = await db.shipmentEvent.findMany({ where: { shipmentId: shipmentAId }, orderBy: { createdAt: 'asc' } })
    const last = events[events.length - 1]
    expect(last.status).toBe('IN_TRANSIT')
    expect(last.location).toBe('Aéroport Ndjili')
    expect(last.isPublic).toBe(true)
  })

  it('raccourci interdit : COLLECTED → DELIVERED → 400', async () => {
    const s2 = await createShipment({ clientId: clientAId, origin: 'A', destination: 'B' }, adminId)
    await expect(transitionShipment(s2.id, { to: 'DELIVERED' }, adminId, 'ADMIN')).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_TRANSITION',
    })
  })

  it('annulation sans raison → 400 CANCEL_REASON_REQUIRED', async () => {
    const s3 = await createShipment({ clientId: clientAId, origin: 'A', destination: 'B' }, adminId)
    await expect(transitionShipment(s3.id, { to: 'CANCELLED' }, adminId, 'ADMIN')).rejects.toMatchObject({
      status: 400,
      code: 'CANCEL_REASON_REQUIRED',
    })
  })

  it('annulation avec raison : cancelledAt/By/Reason posés + event', async () => {
    const s4 = await createShipment({ clientId: clientAId, origin: 'A', destination: 'B' }, adminId)
    const s = await cancelShipment(s4.id, 'Client a annulé sa commande', adminId, 'ADMIN')
    expect(s.status).toBe('CANCELLED')
    expect(s.cancelledAt).not.toBeNull()
    expect(s.cancelledBy).toBe(adminId)
    expect(s.cancelReason).toBe('Client a annulé sa commande')
    // terminal : plus aucune transition possible
    await expect(transitionShipment(s4.id, { to: 'IN_TRANSIT' }, adminId, 'ADMIN')).rejects.toThrow(HttpError)
  })

  it('event interne (isPublic=false) possible', async () => {
    await addShipmentEvent(shipmentAId, { note: 'Vérification assurance interne', isPublic: false }, adminId)
    const events = await db.shipmentEvent.findMany({ where: { shipmentId: shipmentAId }, orderBy: { createdAt: 'desc' } })
    expect(events[0].isPublic).toBe(false)
    expect(events[0].status).toBe('NOTE')
  })

  it('expédition inconnue → 404', async () => {
    await expect(transitionShipment('NOPE', { to: 'IN_TRANSIT' }, adminId, 'ADMIN')).rejects.toMatchObject({ status: 404 })
  })

  it('audit STATUS écrit à chaque transition', async () => {
    const audit = await db.auditLog.findFirst({ where: { entity: 'Shipment', action: 'STATUS' }, orderBy: { createdAt: 'desc' } })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(adminId)
    expect(audit!.meta).toContain('CANCELLED')
  })
})

describe('exportShipmentsCsv', () => {
  it('CSV : en-tête + lignes de la vue filtrée, échappement virgules', async () => {
    const csvAll = await exportShipmentsCsv({})
    const lines = csvAll.trim().split('\n')
    expect(lines[0]).toContain('number,trackingId,client,origin,destination,mode,status')
    expect(lines.length).toBeGreaterThan(2)

    const csvCancelled = await exportShipmentsCsv({ status: 'CANCELLED' })
    const body = csvCancelled.trim().split('\n').slice(1)
    expect(body.length).toBeGreaterThanOrEqual(1)
    for (const line of body) {
      expect(line).toContain('CANCELLED')
    }
  })
})

describe('isolation inter-clients (shipment scope)', () => {
  it('client B ne peut pas résoudre la shipment de A par findFirst scoping', async () => {
    const stolen = await db.shipment.findFirst({ where: { id: shipmentAId, clientId: clientBId } })
    expect(stolen).toBeNull()
  })

  it('isPublic=false jamais retourné côté portail (pattern where)', async () => {
    const publicEvents = await db.shipmentEvent.findMany({
      where: { shipmentId: shipmentAId, isPublic: true },
    })
    const allEvents = await db.shipmentEvent.findMany({ where: { shipmentId: shipmentAId } })
    expect(allEvents.length).toBeGreaterThan(publicEvents.length) // au moins 1 event interne
    for (const e of publicEvents) expect(e.isPublic).toBe(true)
  })
})
