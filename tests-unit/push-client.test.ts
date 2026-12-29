/**
 * Phase 7.8 — coverage hpp-push-client (client Web Push navigateur) :
 * pushSupported / pushPermission (selon les APIs présentes), subscribePush
 * (permission refusée, clé VAPID absente, subscription incomplète, enregistrement
 * serveur OK/KO, base64 URL-safe), unsubscribePush (sans/avec subscription, erreur).
 * Environnement node : window/navigator/Notification/serviceWorker/fetch stubés.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pushPermission, pushSupported, subscribePush, unsubscribePush } from '@/lib/hpp-push-client'

function makeReg(overrides: { subscribe?: unknown; getSubscription?: unknown } = {}) {
  return {
    pushManager: {
      subscribe: vi.fn(overrides.subscribe ?? (async () => null)),
      getSubscription: vi.fn(overrides.getSubscription ?? (async () => null)),
    },
  }
}

function installBrowserEnv(opts?: {
  permission?: NotificationPermission
  requestPermission?: () => Promise<NotificationPermission>
  reg?: ReturnType<typeof makeReg>
  subscribe?: unknown
  getSubscription?: unknown
  fetch?: unknown
}) {
  const reg = opts?.reg ?? makeReg({ subscribe: opts?.subscribe, getSubscription: opts?.getSubscription })
  const notif = {
    permission: opts?.permission ?? ('granted' as NotificationPermission),
    requestPermission: opts?.requestPermission ?? (async () => 'granted' as NotificationPermission),
  }
  const win = {
    PushManager: {},
    Notification: notif,
    atob: (s: string) => Buffer.from(s, 'base64').toString('binary'),
  }
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true })
  vi.stubGlobal(
    'navigator',
    { serviceWorker: { ready: Promise.resolve(reg) } },
  )
  Object.defineProperty(globalThis, 'Notification', { value: notif, configurable: true, writable: true })
  const fetchMock = vi.fn(opts?.fetch ?? (async () => new Response('{}', { status: 200 })))
  vi.stubGlobal('fetch', fetchMock)
  return { reg, notif, fetchMock }
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window
  delete (globalThis as { Notification?: unknown }).Notification
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('pushSupported / pushPermission (Phase 7.8)', () => {
  it('sans window (SSR/Node) → false et unsupported', () => {
    expect(pushSupported()).toBe(false)
    expect(pushPermission()).toBe('unsupported')
  })

  it('APIs navigateur présentes → true + permission courante', () => {
    installBrowserEnv({ permission: 'denied' })
    expect(pushSupported()).toBe(true)
    expect(pushPermission()).toBe('denied')
  })

  it('window sans PushManager → false (via suppression du champ)', () => {
    installBrowserEnv()
    const win = (globalThis as { window?: Record<string, unknown> }).window!
    delete win.PushManager
    expect(pushSupported()).toBe(false)
    expect(pushPermission()).toBe('unsupported')
  })
})

describe('subscribePush (Phase 7.8)', () => {
  beforeEach(() => {
    delete (globalThis as { window?: unknown }).window
    delete (globalThis as { Notification?: unknown }).Notification
  })

  it('appareil non supporté → { ok: false, error notifications non supportées }', async () => {
    const r = await subscribePush()
    expect(r).toEqual({ ok: false, error: 'Notifications non supportées sur cet appareil' })
  })

  it('permission refusée → message explicite, aucun fetch', async () => {
    const { fetchMock } = installBrowserEnv({ requestPermission: async () => 'denied' })
    const r = await subscribePush()
    expect(r.ok).toBe(false)
    expect(r.error).toContain('Permission refusée')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('clé VAPID indisponible (fetch /vapid-public KO) → erreur dédiée', async () => {
    const { fetchMock } = installBrowserEnv({
      fetch: vi.fn(async () => new Response('{}', { status: 401 })),
    })
    const r = await subscribePush()
    expect(r).toEqual({ ok: false, error: 'Clé VAPID indisponible' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe('/api/portail/notifications/vapid-public')
  })

  it('subscription incomplète (sans keys) → erreur dédiée', async () => {
    const reg = makeReg({
      subscribe: async () => ({
        toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/ep' }), // keys manquants
      }),
    })
    installBrowserEnv({
      reg,
      fetch: vi.fn(async () => new Response(JSON.stringify({ publicKey: 'BTestPublicKey' }), { status: 200 })),
    })
    const r = await subscribePush()
    expect(r).toEqual({ ok: false, error: 'Subscription incomplète' })
  })

  it('enregistrement serveur KO → erreur dédiée', async () => {
    let call = 0
    installBrowserEnv({
      subscribe: async () => ({
        toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/ep', keys: { p256dh: 'p256dh-1', auth: 'auth-1' } }),
      }),
      fetch: vi.fn(async () => {
        call++
        if (call === 1) return new Response(JSON.stringify({ publicKey: 'BTestPublicKey' }), { status: 200 })
        return new Response('{}', { status: 500 })
      }),
    })
    const r = await subscribePush()
    expect(r).toEqual({ ok: false, error: 'Enregistrement serveur impossible' })
  })

  it('flux complet OK : subscribe avec applicationServerKey décodée + POST endpoint/keys', async () => {
    const subscribe = vi.fn(async (opts: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => {
      expect(opts.userVisibleOnly).toBe(true)
      // 'BTestPublicKey' en base64url → décodé sans erreur
      expect(opts.applicationServerKey.byteLength).toBeGreaterThan(0)
      return {
        toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/ep-1', keys: { p256dh: 'p256dh-1', auth: 'auth-1' } }),
      }
    })
    const { fetchMock } = installBrowserEnv({
      reg: makeReg({ subscribe }),
      fetch: vi.fn(async (url: string) => {
        if (url === '/api/portail/notifications/vapid-public') {
          return new Response(JSON.stringify({ publicKey: 'BTest-Public_Key1' }), { status: 200 }) // base64url (- et _)
        }
        return new Response('{}', { status: 201 })
      }),
    })
    const r = await subscribePush()
    expect(r).toEqual({ ok: true })
    expect(subscribe).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [subUrl, subInit] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(subUrl).toBe('/api/portail/notifications/subscribe')
    expect(subInit.method).toBe('POST')
    const body = JSON.parse(subInit.body as string)
    expect(body).toEqual({ endpoint: 'https://fcm.googleapis.com/ep-1', keys: { p256dh: 'p256dh-1', auth: 'auth-1' } })
  })

  it('exception navigateur (serviceWorker.ready rejeté) → { ok: false, error message }', async () => {
    installBrowserEnv()
    // casse navigator.serviceWorker.ready après installation → lève dans le try
    Object.defineProperty(globalThis, 'navigator', {
      value: { serviceWorker: { ready: Promise.reject(new Error('service worker mort')) } },
      configurable: true,
      writable: true,
    })
    const r = await subscribePush()
    expect(r.ok).toBe(false)
    expect(r.error).toBe('service worker mort')
  })
})

describe('unsubscribePush (Phase 7.8)', () => {
  beforeEach(() => {
    delete (globalThis as { window?: unknown }).window
    delete (globalThis as { Notification?: unknown }).Notification
  })

  it('aucune subscription → true sans fetch', async () => {
    const { fetchMock } = installBrowserEnv()
    const r = await unsubscribePush()
    expect(r).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('subscription existante → POST unsubscribe + unsubscribe() navigateur → true', async () => {
    const unsubscribe = vi.fn(async () => true)
    const reg = makeReg({
      getSubscription: async () => ({ endpoint: 'https://fcm.googleapis.com/ep-1', unsubscribe }),
    })
    const { fetchMock } = installBrowserEnv({
      reg,
      fetch: vi.fn(async () => new Response('{}', { status: 200 })),
    })
    const r = await unsubscribePush()
    expect(r).toBe(true)
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/portail/notifications/unsubscribe')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ endpoint: 'https://fcm.googleapis.com/ep-1' })
  })

  it('serviceWorker en échec → false (jamais de throw)', async () => {
    installBrowserEnv()
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true })
    const r = await unsubscribePush()
    expect(r).toBe(false)
  })
})
