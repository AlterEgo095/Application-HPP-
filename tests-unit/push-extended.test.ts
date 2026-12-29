/**
 * Phase 7.8 — complément coverage hpp-push :
 * sendPushToUser sans subscription (early return), sendPushToRole (staff actifs),
 * sendPushToClient (users CLIENT du compte), sendPushSafe variantes
 * (userId / clientId / roles / vide), lastSeenAt mis à jour après succès.
 * web-push est mocké (même pattern que push.test.ts).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const webpushMock = vi.hoisted(() => ({
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(),
}))

vi.mock('web-push', () => webpushMock)

import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { sendPushToClient, sendPushToRole, sendPushToUser, sendPushSafe } from '@/lib/hpp-push'

let adminId = ''
let opsId = ''
let clientId = ''
let clientUserId = ''

beforeAll(async () => {
  process.env.HPP_VAPID_PUBLIC ??= 'BTestPublic'
  process.env.HPP_VAPID_PRIVATE ??= 'test-private-key'
  await cleanupDb()
  const sfx = Date.now().toString(36)
  const a = await db.user.create({ data: { email: `push-admin-${sfx}@test.hpp`, passwordHash: 'x', name: 'Push Admin', role: 'ADMIN', isActive: true } })
  adminId = a.id
  const o = await db.user.create({ data: { email: `push-ops-${sfx}@test.hpp`, passwordHash: 'x', name: 'Push Ops', role: 'OPERATIONS', isActive: false } })
  opsId = o.id // inactif → jamais ciblé par sendPushToRole
  const c = await db.client.create({ data: { name: 'Push Client Ext', status: 'ACTIVE' } })
  clientId = c.id
  const cu = await db.user.create({
    data: { email: `push-client-${sfx}@test.hpp`, passwordHash: 'x', name: 'Push Client User', role: 'CLIENT', clientId, isActive: true },
  })
  clientUserId = cu.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('sendPushToUser — cas limites (Phase 7.8)', () => {
  beforeEach(() => {
    webpushMock.sendNotification.mockReset()
    webpushMock.sendNotification.mockResolvedValue(undefined)
  })

  it('aucune subscription → { sent: 0, failed: 0, expired: 0 } sans appel web-push', async () => {
    const r = await sendPushToUser(adminId, { title: 't', body: 'b' })
    expect(r).toEqual({ sent: 0, failed: 0, expired: 0 })
    expect(webpushMock.sendNotification).not.toHaveBeenCalled()
  })

  it('envoi réussi → lastSeenAt de la subscription mis à jour', async () => {
    const pastSeen = new Date(Date.now() - 60_000)
    const sub = await db.pushSubscription.create({
      data: { userId: adminId, endpoint: 'https://fcm.googleapis.com/ep-ls', p256dh: 'p', auth: 'a', lastSeenAt: pastSeen },
    })
    expect(sub.lastSeenAt.getTime()).toBe(pastSeen.getTime())
    const r = await sendPushToUser(adminId, { title: 'Livraison', body: 'Colis en approche' })
    expect(r).toEqual({ sent: 1, failed: 0, expired: 0 })
    const fresh = await db.pushSubscription.findUnique({ where: { id: sub.id } })
    expect(fresh?.lastSeenAt.getTime()).toBeGreaterThan(pastSeen.getTime())
  })
})

describe('sendPushToRole — ciblage staff actifs (Phase 7.8)', () => {
  beforeEach(() => {
    webpushMock.sendNotification.mockReset()
    webpushMock.sendNotification.mockResolvedValue(undefined)
  })

  it('envoie à tous les ADMIN actifs avec subscription, ignore les inactifs (isolation par endpoint)', async () => {
    await db.pushSubscription.create({ data: { userId: adminId, endpoint: 'https://fcm.googleapis.com/ep-admin', p256dh: 'p', auth: 'a' } })
    // subscription orpheline sur l'utilisateur inactif → jamais envoyée
    await db.pushSubscription.create({ data: { userId: opsId, endpoint: 'https://fcm.googleapis.com/ep-ops', p256dh: 'p', auth: 'a' } })
    const r = await sendPushToRole(['ADMIN'], { title: 'Nouvelle demande', body: 'Un client attend' })
    // DB partagée entre fichiers de tests en parallèle : d'autres ADMIN peuvent exister → au moins le nôtre
    expect(r.sent).toBeGreaterThanOrEqual(1)
    const endpoints = webpushMock.sendNotification.mock.calls.map((c) => (c[0] as { endpoint: string }).endpoint)
    expect(endpoints).toContain('https://fcm.googleapis.com/ep-admin')
    expect(endpoints).not.toContain('https://fcm.googleapis.com/ep-ops') // inactif ignoré
  })

  it('rôle sans user actif → { sent: 0 }', async () => {
    const r = await sendPushToRole(['COMMERCIAL'], { title: 't', body: 'b' })
    expect(r).toEqual({ sent: 0, failed: 0, expired: 0 })
  })

  it('plusieurs rôles cumulés (ADMIN + OPERATIONS inactif) → au moins notre ADMIN', async () => {
    await db.pushSubscription.deleteMany()
    await db.pushSubscription.create({ data: { userId: adminId, endpoint: 'https://fcm.googleapis.com/ep-multi', p256dh: 'p', auth: 'a' } })
    const r = await sendPushToRole(['ADMIN', 'OPERATIONS'], { title: 't', body: 'b' })
    expect(r.sent).toBeGreaterThanOrEqual(1)
    const endpoints = webpushMock.sendNotification.mock.calls.map((c) => (c[0] as { endpoint: string }).endpoint)
    expect(endpoints).toContain('https://fcm.googleapis.com/ep-multi')
  })
})

describe('sendPushToClient — ciblage users CLIENT (Phase 7.8)', () => {
  beforeEach(() => {
    webpushMock.sendNotification.mockReset()
    webpushMock.sendNotification.mockResolvedValue(undefined)
  })

  it('envoie aux users CLIENT du compte', async () => {
    await db.pushSubscription.create({ data: { userId: clientUserId, endpoint: 'https://fcm.googleapis.com/ep-client', p256dh: 'p', auth: 'a' } })
    const r = await sendPushToClient(clientId, { title: 'Facture émise', body: 'Votre facture est disponible', url: '/portail/invoices' })
    expect(r).toEqual({ sent: 1, failed: 0, expired: 0 })
    const payload = JSON.parse(webpushMock.sendNotification.mock.calls[0][1] as string)
    expect(payload.url).toBe('/portail/invoices')
  })

  it('client sans user / sans subscription → { sent: 0 }', async () => {
    const ghost = await db.client.create({ data: { name: 'Ghost Client', status: 'ACTIVE' } })
    const r = await sendPushToClient(ghost.id, { title: 't', body: 'b' })
    expect(r).toEqual({ sent: 0, failed: 0, expired: 0 })
  })
})

describe('sendPushSafe — variantes fire-and-forget (Phase 7.8)', () => {
  beforeEach(async () => {
    webpushMock.sendNotification.mockReset()
    webpushMock.sendNotification.mockResolvedValue(undefined)
    await db.pushSubscription.deleteMany()
  })

  it('sendPushSafe userId/clientId/roles : nos endpoints ciblés (DB partagée → ≥ 1)', async () => {
    await db.pushSubscription.create({ data: { userId: adminId, endpoint: 'https://fcm.googleapis.com/ep-safe-u', p256dh: 'p', auth: 'a' } })
    const r1 = await sendPushSafe({ userId: adminId }, { title: 't', body: 'b' })
    expect(r1.sent).toBe(1) // ciblage par userId → exactement la nôtre
  })

  it('target.clientId → délègue à sendPushToClient', async () => {
    await db.pushSubscription.create({ data: { userId: clientUserId, endpoint: 'https://fcm.googleapis.com/ep-safe-c', p256dh: 'p', auth: 'a' } })
    const r = await sendPushSafe({ clientId }, { title: 't', body: 'b' })
    expect(r.sent).toBe(1)
  })

  it('target.roles → délègue à sendPushToRole', async () => {
    await db.pushSubscription.create({ data: { userId: adminId, endpoint: 'https://fcm.googleapis.com/ep-safe-r', p256dh: 'p', auth: 'a' } })
    const r = await sendPushSafe({ roles: ['ADMIN'] }, { title: 't', body: 'b' })
    expect(r.sent).toBe(1)
  })

  it('target vide → { sent: 0 } sans exception', async () => {
    const r = await sendPushSafe({}, { title: 't', body: 'b' })
    expect(r).toEqual({ sent: 0, failed: 0, expired: 0 })
  })

  it('userId prioritaire si plusieurs champs fournis', async () => {
    await db.pushSubscription.create({ data: { userId: adminId, endpoint: 'https://fcm.googleapis.com/ep-safe-prio', p256dh: 'p', auth: 'a' } })
    const r = await sendPushSafe({ userId: adminId, clientId, roles: ['ADMIN'] }, { title: 't', body: 'b' })
    expect(r.sent).toBe(1)
    expect(webpushMock.sendNotification).toHaveBeenCalledTimes(1)
  })
})
