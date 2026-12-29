/**
 * Phase 7.8 — dernière passe de coverage services métier :
 * - hpp-quote-service : ligne avec description vide / quantité ≤ 0 → LINE_INVALID.
 * - hpp-push : livraison réelle — endpoint expiré (410/404) → désabonnement ;
 *   échec autre (500) → gardé en base + failed.
 * - hpp-shipment-service : épuisement du générateur de trackingId → 500
 *   (randomBytes mocké constant → candidats identiques déjà pris).
 * - hpp-offline : branches IndexedDB réelles en échec transaction (queue),
 *   initOfflineQueue sans window (SSR).
 * - hpp-offline-cache : requêtes IndexedDB qui échouent (onerror) → best effort.
 * - hpp-webauthn : credential sans transports en vérification, removeCredential
 *   inexistant, transports CSV vide ; hpp-webauthn-client : vérification sans
 *   message d'erreur serveur.
 * DB dédiée db/test-custom.db — aucun appel réseau (web-push mocké).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const swa = vi.hoisted(() => ({
  generateRegistrationOptions: vi.fn(),
  verifyRegistrationResponse: vi.fn(),
  generateAuthenticationOptions: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
}))
vi.mock('@simplewebauthn/server', () => swa)

const swb = vi.hoisted(() => ({
  startRegistration: vi.fn(),
  startAuthentication: vi.fn(),
}))
vi.mock('@simplewebauthn/browser', () => swb)

const webPushMock = vi.hoisted(() => ({
  sendNotification: vi.fn(async () => undefined),
  setVapidDetails: vi.fn(),
}))
vi.mock('web-push', () => webPushMock)

// randomBytes constant → trackingId identique à chaque tentative (épuisement du retry)
vi.mock('crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('crypto')>()
  return { ...actual, randomBytes: vi.fn((n: number) => Buffer.alloc(n, 0xab)) }
})

import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { createQuote } from '@/lib/hpp-quote-service'
import { sendPushToUser } from '@/lib/hpp-push'
import { createShipment, generateTrackingId } from '@/lib/hpp-shipment-service'
import { initOfflineQueue, setQueueStore, enqueueMutation, getQueueStore, pendingMutationsCount } from '@/lib/hpp-offline'
import { cacheClientsList, readClientsCache } from '@/lib/hpp-offline-cache'
import { generateRegisterOptions, verifyRegistration, removeCredential } from '@/lib/hpp-webauthn'
import { registerBiometric } from '@/lib/hpp-webauthn-client'

let staff: { id: string }
let clientA: { id: string }

beforeEach(async () => {
  await cleanupDb()
  webPushMock.sendNotification.mockClear()
  webPushMock.setVapidDetails.mockClear()
  swa.generateRegistrationOptions.mockReset()
  swa.verifyRegistrationResponse.mockReset()
  swb.startRegistration.mockReset()
  swb.startAuthentication.mockReset()
  staff = await db.user.create({ data: { email: 'push78-staff@test.hpp', passwordHash: 'x', name: 'Staff Push 78', role: 'ADMIN' } })
  clientA = await db.client.create({ data: { name: 'Client Push 78', email: 'push78@test.cd', status: 'ACTIVE' } })
  process.env.HPP_UPLOAD_DIR = '/tmp/hpp-test-storage/uploads'
  process.env.HPP_INVOICE_DIR = '/tmp/hpp-test-storage/invoices'
})

afterEach(() => {
  setQueueStore(null)
  delete (globalThis as { indexedDB?: unknown }).indexedDB
  delete (globalThis as { window?: unknown }).window
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('hpp-quote-service — validation des lignes (Phase 7.8)', () => {
  it('ligne sans description / quantité 0 / prix négatif → 400 LINE_INVALID', async () => {
    await expect(
      createQuote({ clientId: clientA.id, lines: [{ description: '   ', quantity: 1, unitPrice: 10 }], createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'LINE_INVALID' })
    await expect(
      createQuote({ clientId: clientA.id, lines: [{ description: 'X', quantity: 0, unitPrice: 10 }], createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'LINE_INVALID' })
    await expect(
      createQuote({ clientId: clientA.id, lines: [{ description: 'X', quantity: 1, unitPrice: -5 }], createdBy: staff.id }),
    ).rejects.toMatchObject({ status: 400, code: 'LINE_INVALID' })
  })

  it('generateTrackingId : format TRK-16HEX (contrat externe)', () => {
    expect(generateTrackingId()).toMatch(/^TRK-[0-9A-F]{16}$/)
  })
})

describe('hpp-push — livraison réelle (Phase 7.8)', () => {
  async function subscribe(userId: string, endpoint: string) {
    return db.pushSubscription.create({
      data: { userId, endpoint, p256dh: 'p256dh-key-78', auth: 'auth-key-78', device: 'Test device' },
    })
  }

  it('endpoint expiré 410 → subscription supprimée (hygiène auto) + expired', async () => {
    process.env.HPP_VAPID_PUBLIC = 'pub-78'
    process.env.HPP_VAPID_PRIVATE = 'priv-78'
    const user = await db.user.create({ data: { email: 'push78u@test.hpp', passwordHash: 'x', name: 'Push U', role: 'CLIENT', clientId: clientA.id } })
    const sub = await subscribe(user.id, 'https://push.example/expired-410')
    webPushMock.sendNotification.mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410 }))
    const summary = await sendPushToUser(user.id, { title: 't', body: 'b' })
    expect(summary).toEqual({ sent: 0, failed: 0, expired: 1 })
    expect(await db.pushSubscription.count({ where: { id: sub.id } })).toBe(0)
    delete process.env.HPP_VAPID_PUBLIC
    delete process.env.HPP_VAPID_PRIVATE
  })

  it('endpoint disparu 404 → même traitement (expired)', async () => {
    process.env.HPP_VAPID_PUBLIC = 'pub-78'
    process.env.HPP_VAPID_PRIVATE = 'priv-78'
    const user = await db.user.create({ data: { email: 'push78v@test.hpp', passwordHash: 'x', name: 'Push V', role: 'CLIENT', clientId: clientA.id } })
    await subscribe(user.id, 'https://push.example/gone-404')
    webPushMock.sendNotification.mockRejectedValueOnce(Object.assign(new Error('not found'), { statusCode: 404 }))
    const summary = await sendPushToUser(user.id, { title: 't', body: 'b' })
    expect(summary.expired).toBe(1)
    expect(await db.pushSubscription.count()).toBe(0)
    delete process.env.HPP_VAPID_PUBLIC
    delete process.env.HPP_VAPID_PRIVATE
  })

  it('échec transient 500 → subscription gardée + failed (retry au prochain envoi)', async () => {
    process.env.HPP_VAPID_PUBLIC = 'pub-78'
    process.env.HPP_VAPID_PRIVATE = 'priv-78'
    const user = await db.user.create({ data: { email: 'push78w@test.hpp', passwordHash: 'x', name: 'Push W', role: 'CLIENT', clientId: clientA.id } })
    const sub = await subscribe(user.id, 'https://push.example/flaky')
    webPushMock.sendNotification.mockRejectedValueOnce(Object.assign(new Error('boom'), { statusCode: 500 }))
    const summary = await sendPushToUser(user.id, { title: 't', body: 'b' })
    expect(summary).toEqual({ sent: 0, failed: 1, expired: 0 })
    expect(await db.pushSubscription.count({ where: { id: sub.id } })).toBe(1)
    delete process.env.HPP_VAPID_PUBLIC
    delete process.env.HPP_VAPID_PRIVATE
  })

  it('succès + update lastSeenAt qui échoue → envoi quand même compté (best effort)', async () => {
    process.env.HPP_VAPID_PUBLIC = 'pub-78'
    process.env.HPP_VAPID_PRIVATE = 'priv-78'
    const user = await db.user.create({ data: { email: 'push78x@test.hpp', passwordHash: 'x', name: 'Push X', role: 'CLIENT', clientId: clientA.id } })
    await subscribe(user.id, 'https://push.example/ok')
    const spy = vi.spyOn(db.pushSubscription, 'update').mockRejectedValueOnce(new Error('update lost'))
    webPushMock.sendNotification.mockResolvedValueOnce(undefined)
    const summary = await sendPushToUser(user.id, { title: 't', body: 'b' })
    expect(summary).toEqual({ sent: 1, failed: 0, expired: 0 })
    spy.mockRestore()
    delete process.env.HPP_VAPID_PUBLIC
    delete process.env.HPP_VAPID_PRIVATE
  })
})

describe('hpp-shipment-service — épuisement trackingId (Phase 7.8)', () => {
  it('5 candidats identiques déjà en DB → 500 TRACKING_GEN_FAILED', async () => {
    // randomBytes mocké constant → generateTrackingId() toujours identique
    const fixed = generateTrackingId()
    await db.shipment.create({ data: { number: 'EXP-2026-9901', trackingId: fixed, clientId: clientA.id, origin: 'Kin', destination: 'Lubumbashi' } })
    await expect(
      createShipment({ clientId: clientA.id, origin: 'Kinshasa', destination: 'Goma' }, staff.id),
    ).rejects.toMatchObject({ status: 500, code: 'TRACKING_GEN_FAILED' })
  })
})

describe('hpp-offline — branches IndexedDB en échec + SSR (Phase 7.8)', () => {
  function installFakeIdbFailTx() {
    const stores = new Map<string, Map<string, unknown>>()
    const idb = {
      open: () => {
        const req: { result: unknown; onupgradeneeded?: (() => void) | null; onsuccess?: (() => void) | null } = { result: null, onupgradeneeded: null, onsuccess: null }
        setTimeout(() => {
          req.result = {
            objectStoreNames: { contains: () => true },
            createObjectStore: (s: string) => void stores.set(s, new Map()),
            transaction: () => {
              throw new Error('tx KO')
            },
            close: () => undefined,
          }
          req.onupgradeneeded?.()
          req.onsuccess?.()
        }, 0)
        return req
      },
    }
    Object.defineProperty(globalThis, 'indexedDB', { value: idb, configurable: true, writable: true })
    return stores
  }

  it('queue : open OK mais transaction KO → put/getAll/delete basculent en mémoire (catch)', async () => {
    installFakeIdbFailTx()
    setQueueStore(null)
    await enqueueMutation('notification-read', '/api/offline-tx-ko', { ok: true }, { silent: true })
    expect(await pendingMutationsCount()).toBe(1)
    const all = await getQueueStore().getAll()
    expect(all).toHaveLength(1)
    await getQueueStore().delete(all[0].id)
    expect(await pendingMutationsCount()).toBe(0)
  })

  it('initOfflineQueue sans window (SSR) → no-op sans exception', () => {
    expect(() => initOfflineQueue()).not.toThrow()
  })
})

describe('hpp-offline-cache — requêtes IndexedDB qui échouent (Phase 7.8)', () => {
  function installFakeIdbFailReq() {
    const idb = {
      open: () => {
        const req: { result: unknown; onupgradeneeded?: (() => void) | null; onsuccess?: (() => void) | null } = { result: null, onupgradeneeded: null, onsuccess: null }
        setTimeout(() => {
          req.result = {
            objectStoreNames: { contains: () => true },
            createObjectStore: () => undefined,
            transaction: () => {
              const tx: { oncomplete?: (() => void) | null; onerror?: (() => void) | null } = { oncomplete: null, onerror: null }
              const objStore = {
                put: () => {
                  const r: { onerror?: (() => void) | null } = {}
                  setTimeout(() => {
                    r.onerror?.()
                    tx.onerror?.() // le module attend tx.onerror pour rejeter la Promise d'écriture
                  }, 0)
                  return r
                },
                get: () => {
                  const r: { onerror?: (() => void) | null } = {}
                  setTimeout(() => r.onerror?.(), 0) // le module attend req.onerror pour rejeter la Promise de lecture
                  return r
                },
              }
              return Object.assign(tx, { objectStore: () => objStore })
            },
            close: () => undefined,
          }
          req.onupgradeneeded?.()
          req.onsuccess?.()
        }, 0)
        return req
      },
    }
    Object.defineProperty(globalThis, 'indexedDB', { value: idb, configurable: true, writable: true })
  }

  it('onerror sur put/get → silencieux : écriture no-op, lecture null (best effort)', async () => {
    installFakeIdbFailReq()
    await expect(cacheClientsList([{ id: 'c1' }])).resolves.toBeUndefined()
    await expect(readClientsCache()).resolves.toBeNull()
  })
})

describe('hpp-webauthn / hpp-webauthn-client — branches fines (Phase 7.8)', () => {
  let clientUserId = ''

  beforeEach(async () => {
    const u = await db.user.create({ data: { email: 'fine78@test.hpp', passwordHash: 'x', name: 'Fine 78', role: 'CLIENT', clientId: clientA.id } })
    clientUserId = u.id
  })

  it('verifyRegistration : credential sans transports → transports null (pas de tableau vide)', async () => {
    swa.verifyRegistrationResponse.mockResolvedValue({
      verified: true,
      registrationInfo: { credential: { id: 'cred-notrans', publicKey: new Uint8Array([1]), counter: 0, transports: [] } },
    })
    const r = await verifyRegistration({ id: 'cred-notrans' } as never, 'challenge')
    expect(r.transports).toBeNull()
  })

  it('removeCredential : ligne inexistante → false (sans delete ni audit)', async () => {
    expect(await removeCredential(clientUserId, 'cred-fantome-78')).toBe(false)
    expect(await db.auditLog.count({ where: { action: 'WEBAUTHN_REMOVED' } })).toBe(0)
  })

  it('generateRegisterOptions : transports CSV vide/espaces → excludeCredentials sans transports', async () => {
    await db.webAuthnCredential.create({
      data: { userId: clientUserId, credentialId: 'cred-blank', publicKey: 'pk', counter: 0, transports: '  ,  ' },
    })
    swa.generateRegistrationOptions.mockImplementation(async (args: { excludeCredentials?: unknown[] }) => ({
      excludeCredentials: args.excludeCredentials ?? [],
    }))
    const options = await generateRegisterOptions({ id: clientUserId, email: 'fine78@test.hpp' })
    expect(options.excludeCredentials).toEqual([{ id: 'cred-blank', transports: undefined }])
  })

  it('registerBiometric : vérification serveur KO sans message → "Vérification échouée"', async () => {
    let call = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        call++
        return call === 1
          ? new Response(JSON.stringify({ challenge: 'c' }), { status: 200 })
          : new Response(JSON.stringify({}), { status: 400 })
      }),
    )
    swb.startRegistration.mockResolvedValueOnce({ id: 'att-78' })
    const r = await registerBiometric()
    expect(r).toEqual({ ok: false, error: 'Vérification échouée' })
  })

  it('registerBiometric : erreur sans name ni message → fallback "Erreur biométrique"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })))
    swb.startRegistration.mockRejectedValueOnce({ name: 'DataError' })
    const r = await registerBiometric()
    expect(r).toEqual({ ok: false, error: 'Erreur biométrique' })
  })
})
