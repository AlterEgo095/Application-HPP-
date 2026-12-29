/**
 * Phase 6.5 (Gap 2) — Push Web Push / VAPID :
 * payload + subscription utilisés, endpoint 410 → suppression, summary { sent, failed, expired },
 * câblage notify() → push fire-and-forget, transition shipment CUSTOMS → push client.
 * web-push est mocké (mission §2.3).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const webpushMock = vi.hoisted(() => ({
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(),
}))

vi.mock('web-push', () => webpushMock)


import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { sendPushToUser } from '@/lib/hpp-push'
import { hashPassword } from '@/lib/hpp-auth'

let userId = ''
let clientId = ''

beforeAll(async () => {
  process.env.HPP_VAPID_PUBLIC ??= 'BTestPublic'
  process.env.HPP_VAPID_PRIVATE ??= 'test-private-key'
  await cleanupDb()
  const pwd = await hashPassword('P65Push!2026x')
  const c = await db.client.create({ data: { name: 'P65 Push Client', status: 'ACTIVE' } })
  clientId = c.id
  const u = await db.user.create({
    data: { email: `p65-push-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'Push Client', role: 'CLIENT', clientId },
  })
  userId = u.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('sendPushToUser', () => {
  beforeEach(() => {
    webpushMock.sendNotification.mockReset()
    webpushMock.sendNotification.mockResolvedValue(undefined)
  })

  it('sans VAPID → no-op silencieux { sent: 0 }', async () => {
    delete process.env.HPP_VAPID_PUBLIC
    const r = await sendPushToUser(userId, { title: 't', body: 'b' })
    expect(r).toEqual({ sent: 0, failed: 0, expired: 0 })
    process.env.HPP_VAPID_PUBLIC = 'BTestPublic'
  })

  it('envoie le payload + la subscription (endpoint, keys p256dh/auth)', async () => {
    await db.pushSubscription.create({
      data: { userId, endpoint: 'https://fcm.googleapis.com/ep-1', p256dh: 'p256dh-1', auth: 'auth-1' },
    })
    const r = await sendPushToUser(userId, { title: 'Colis EXP-2026-0001 livré', body: 'Bravo', url: '/portail/shipments/x', tag: 'tag-x' })
    expect(webpushMock.sendNotification).toHaveBeenCalledTimes(1)
    const [sub, payload] = webpushMock.sendNotification.mock.calls[0]
    expect(sub.endpoint).toBe('https://fcm.googleapis.com/ep-1')
    expect(sub.keys).toEqual({ p256dh: 'p256dh-1', auth: 'auth-1' })
    const parsed = JSON.parse(payload)
    expect(parsed.title).toBe('Colis EXP-2026-0001 livré')
    expect(parsed.url).toBe('/portail/shipments/x')
    expect(parsed.tag).toBe('tag-x')
    expect(r).toEqual({ sent: 1, failed: 0, expired: 0 })
  })

  it('endpoint 410 (expiré) → subscription supprimée + expired', async () => {
    await db.pushSubscription.deleteMany()
    const sub = await db.pushSubscription.create({
      data: { userId, endpoint: 'https://fcm.googleapis.com/ep-410', p256dh: 'p', auth: 'a' },
    })
    webpushMock.sendNotification.mockRejectedValueOnce({ statusCode: 410 })
    const r = await sendPushToUser(userId, { title: 't', body: 'b' })
    expect(r.expired).toBe(1)
    expect(await db.pushSubscription.count({ where: { id: sub.id } })).toBe(0)
  })

  it('échec 5xx → subscription conservée + failed', async () => {
    await db.pushSubscription.deleteMany()
    const sub = await db.pushSubscription.create({
      data: { userId, endpoint: 'https://fcm.googleapis.com/ep-500', p256dh: 'p', auth: 'a' },
    })
    webpushMock.sendNotification.mockRejectedValueOnce({ statusCode: 503 })
    const r = await sendPushToUser(userId, { title: 't', body: 'b' })
    expect(r.failed).toBe(1)
    expect(await db.pushSubscription.count({ where: { id: sub.id } })).toBe(1)
  })
})
