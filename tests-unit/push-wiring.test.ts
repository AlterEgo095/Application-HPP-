/**
 * Phase 6.5 (Gap 2) — câblage push fire-and-forget :
 * notify() → sendPushSafe (user / clientId, URL déduite), transition shipment → push client.
 * @/lib/hpp-push est mocké (web-push direct testé dans push.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const pushSafeMock = vi.hoisted(() => ({ sendPushSafe: vi.fn() }))
vi.mock('@/lib/hpp-push', () => pushSafeMock)

import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { notify } from '@/lib/hpp-notify'
import { transitionShipment, createShipment } from '@/lib/hpp-shipment-service'
import { hashPassword } from '@/lib/hpp-auth'

let userId = ''
let clientId = ''
let staffId = ''

async function flush() {
  await new Promise((r) => setTimeout(r, 30))
}

beforeAll(async () => {
  await cleanupDb()
  const pwd = await hashPassword('P65Push!2026x')
  const c = await db.client.create({ data: { name: 'P65 Wiring Client', status: 'ACTIVE' } })
  clientId = c.id
  const u = await db.user.create({
    data: { email: `p65-wiring-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'Wiring Client', role: 'CLIENT', clientId },
  })
  userId = u.id
  const s = await db.user.create({
    data: { email: `p65-wiring-staff-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'Staff Ops', role: 'OPERATIONS' },
  })
  staffId = s.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('Câblage notify() → push (fire-and-forget)', () => {
  it('notify({ userId }) CLIENT → push avec URL portail déduite du type', async () => {
    await notify({ userId, type: 'QUOTE_SENT', title: 'Nouveau devis', body: 'DEV-2026-0001 reçu' })
    await vi.waitFor(() => expect(pushSafeMock.sendPushSafe).toHaveBeenCalled())
    const [target, payload] = pushSafeMock.sendPushSafe.mock.calls[0]
    expect(target).toEqual({ userId })
    expect(payload.url).toBe('/portail/quotes')
    expect(payload.title).toBe('Nouveau devis')
    expect(payload.body).toContain('DEV-2026-0001')
  })

  it('notify({ userId }) STAFF → URL gestion', async () => {
    pushSafeMock.sendPushSafe.mockClear()
    await notify({ userId: staffId, type: 'MESSAGE_NEW', title: 'Nouveau message client', body: 'Bonjour', meta: { threadId: 'th-9' } })
    await vi.waitFor(() => expect(pushSafeMock.sendPushSafe).toHaveBeenCalled())
    const [, payload] = pushSafeMock.sendPushSafe.mock.calls[0]
    expect(payload.url).toBe('/gestion/messages/th-9')
  })

  it('notify({ clientId }) → push au(x) user(s) client du compte (shipmentId → URL détail)', async () => {
    await notify({ clientId, type: 'SHIPMENT_STATUS', title: 'Colis', body: 'En douane', meta: { shipmentId: 'shp-1' } })
    await vi.waitFor(() => expect(pushSafeMock.sendPushSafe).toHaveBeenCalled())
    const [target, payload] = pushSafeMock.sendPushSafe.mock.calls[0]
    expect(target).toEqual({ clientId })
    expect(payload.url).toBe('/portail/shipments/shp-1')
  })

  it('MESSAGE_NEW avec threadId → tag par thread', async () => {
    pushSafeMock.sendPushSafe.mockClear()
    await notify({ clientId, type: 'MESSAGE_NEW', title: 'Nouveau message de HPP', body: 'Bonjour', meta: { threadId: 'th-42' } })
    await vi.waitFor(() => expect(pushSafeMock.sendPushSafe).toHaveBeenCalled())
    const [, payload] = pushSafeMock.sendPushSafe.mock.calls[0]
    expect(payload.url).toBe('/portail/messages/th-42')
    expect(payload.tag).toBe('msg-th-42')
  })

  it('push en erreur n\u2019interrompt JAMAIS notify() (fire-and-forget)', async () => {
    pushSafeMock.sendPushSafe.mockRejectedValue(new Error('boom'))
    await expect(notify({ userId, type: 'QUOTE_SENT', title: 't', body: 'b' })).resolves.toBeUndefined()
    await flush()
    pushSafeMock.sendPushSafe.mockReset()
  })
})

describe('Trigger shipment transition → push client (D18)', () => {
  it('transition IN_TRANSIT → CUSTOMS : notification SHIPMENT_STATUS au client du colis', async () => {
    const shipment = await createShipment({ clientId, origin: 'Kinshasa', destination: 'Lubumbashi' }, staffId)
    await transitionShipment(shipment.id, { to: 'IN_TRANSIT' }, staffId, 'OPERATIONS')
    await transitionShipment(shipment.id, { to: 'CUSTOMS', note: 'Arrivée au port' }, staffId, 'OPERATIONS')
    await vi.waitFor(() => {
      const customsCalls = pushSafeMock.sendPushSafe.mock.calls.filter(([, p]) => p.title.includes('douane'))
      expect(customsCalls.length).toBeGreaterThanOrEqual(1)
    })
    const [, payload] = pushSafeMock.sendPushSafe.mock.calls.find(([, p]) => p.title.includes('douane'))!
    expect(payload.title).toContain(shipment.number)
    expect(payload.body.toLowerCase()).toContain('dédouanement')
    expect(payload.url).toBe(`/portail/shipments/${shipment.id}`)
  })

  it('transition DELIVERED → push "livré"', async () => {
    const shipment = await createShipment({ clientId, origin: 'A', destination: 'B' }, staffId)
    await transitionShipment(shipment.id, { to: 'IN_TRANSIT' }, staffId, 'OPERATIONS')
    await transitionShipment(shipment.id, { to: 'DELIVERED' }, staffId, 'OPERATIONS')
    await vi.waitFor(() => {
      const calls = pushSafeMock.sendPushSafe.mock.calls.filter(([, p]) => p.title.includes('livré'))
      expect(calls.length).toBeGreaterThanOrEqual(1)
    })
  })

  it('COLLECTED (création) ne déclenche PAS de push client', async () => {
    pushSafeMock.sendPushSafe.mockReset()
    await createShipment({ clientId, origin: 'A', destination: 'C' }, staffId)
    await flush()
    expect(pushSafeMock.sendPushSafe).not.toHaveBeenCalled()
  })
})
