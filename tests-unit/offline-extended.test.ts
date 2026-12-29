/**
 * Phase 7.8 — complément coverage hpp-offline :
 * branches IndexedDB réelles via un fake IDB en mémoire (getAll/put/delete/cachePut/
 * cacheGet), fallback mémoire quand IndexedDB échoue, defaultFetcher (fetch natif
 * levant sur URL relative → backoff), logConflict, listeners UI (onQueueChange),
 * initOfflineQueue (boot + event online), toasts non-silencieux (sonner mocké).
 * Aucun appel réseau : les URL utilisées sont relatives → fetch natif lève immédiatement.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => {
  const toastFn = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() })
  return { toast: toastFn }
})

import { toast } from 'sonner'
import {
  cachedFetch,
  enqueueMutation,
  getQueueStore,
  initOfflineQueue,
  MAX_RETRIES,
  onQueueChange,
  pendingMutationsCount,
  replayQueue,
  setQueueStore,
  type QueueStore,
  type QueuedMutation,
} from '@/lib/hpp-offline'

// ---------- Fake IndexedDB (in-memory, sémantique request/transaction) ----------
type FakeReq = { result?: unknown; onsuccess?: (() => void) | null; onerror?: (() => void) | null }

function installFakeIdb(opts?: { failOpen?: boolean; failTx?: boolean }) {
  const stores = new Map<string, Map<string, unknown>>()
  const idb = {
    open: (_name: string, _version?: number) => {
      if (opts?.failOpen) throw new Error('IndexedDB indisponible')
      const req: FakeReq & { result: unknown; onupgradeneeded?: (() => void) | null } = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null }
      setTimeout(() => {
        req.result = {
          objectStoreNames: { contains: (s: string) => stores.has(s) },
          createObjectStore: (s: string) => {
            stores.set(s, new Map())
          },
          transaction: (storeName: string, _mode?: string) => {
            if (opts?.failTx) throw new Error('transaction échouée')
            let store = stores.get(storeName)
            if (!store) {
              store = new Map()
              stores.set(storeName, store)
            }
            const st = store!
            const objStore = {
              put: (value: unknown, key?: string) => {
                const r: FakeReq = {}
                setTimeout(() => {
                  st.set((key ?? (value as { id: string }).id) as string, value)
                  r.result = undefined
                  r.onsuccess?.()
                }, 0)
                return r
              },
              get: (key: string) => {
                const r: FakeReq = {}
                setTimeout(() => {
                  r.result = st.get(key) ?? null
                  r.onsuccess?.()
                }, 0)
                return r
              },
              getAll: () => {
                const r: FakeReq = {}
                setTimeout(() => {
                  r.result = [...st.values()]
                  r.onsuccess?.()
                }, 0)
                return r
              },
              delete: (key: string) => {
                const r: FakeReq = {}
                setTimeout(() => {
                  st.delete(key)
                  r.onsuccess?.()
                }, 0)
                return r
              },
            }
            const tx: { objectStore: () => typeof objStore; oncomplete: (() => void) | null; onerror: (() => void) | null } = {
              objectStore: () => objStore,
              oncomplete: null,
              onerror: null,
            }
            setTimeout(() => tx.oncomplete?.(), 1)
            return tx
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

function memoryStore(): QueueStore & { rows: Map<string, QueuedMutation> } {
  const rows = new Map<string, QueuedMutation>()
  return {
    rows,
    async getAll() {
      return [...rows.values()]
    },
    async put(m) {
      rows.set(m.id, m)
    },
    async delete(id) {
      rows.delete(id)
    },
  }
}

beforeEach(() => {
  vi.mocked(toast).mockClear()
  vi.mocked(toast.success).mockClear()
  vi.mocked(toast.error).mockClear()
})

afterEach(() => {
  setQueueStore(null)
  delete (globalThis as { indexedDB?: unknown }).indexedDB
  delete (globalThis as { window?: unknown }).window
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Queue via fake IndexedDB (Phase 7.8)', () => {
  it('getQueueStore par défaut : put/getAll/delete roundtrip à travers IndexedDB', async () => {
    installFakeIdb()
    setQueueStore(null)
    const store = getQueueStore()
    await enqueueMutation('message-reply', '/api/portail/messages/t9', { body: 'via idb' }, { silent: true })
    expect(await pendingMutationsCount()).toBe(1)
    const all = await store.getAll()
    expect(all).toHaveLength(1)
    expect(all[0].body).toEqual({ body: 'via idb' })
    await store.delete(all[0].id)
    expect(await pendingMutationsCount()).toBe(0)
  })

  it('IndexedDB en échec d’open → fallback mémoire transparent', async () => {
    installFakeIdb({ failOpen: true })
    setQueueStore(null)
    await enqueueMutation('claim-create', '/api/portail/claims', { subject: 'fallback' }, { silent: true })
    expect(await pendingMutationsCount()).toBe(1)
    await replayQueue({ fetcher: null, silent: true })
    expect(await pendingMutationsCount()).toBe(1) // fetcher null → conservée
  })
})

describe('replayQueue — branches restantes (Phase 7.8)', () => {
  it('fetcher null explicite → toutes les mutations restent en file', async () => {
    const store = memoryStore()
    await enqueueMutation('notification-read', '/api/x', {}, { method: 'PATCH', silent: true, store })
    const summary = await replayQueue({ store, fetcher: null, silent: true })
    expect(summary.kept).toBe(1)
    expect(await store.getAll()).toHaveLength(1)
  })

  it('sans fetcher injecté → defaultFetcher (fetch natif, URL relative → échec) → backoff', async () => {
    installFakeIdb()
    setQueueStore(null)
    await enqueueMutation('shipment-transition', '/api/gestion/shipments/x/transition', { to: 'CUSTOMS' }, { silent: true })
    const summary = await replayQueue({ silent: true }) // pas de fetcher → defaultFetcher
    expect(summary.kept).toBe(1)
    const [m] = await getQueueStore().getAll()
    expect(m.retryCount).toBe(1)
    expect(m.nextRetryAt).toBeGreaterThan(Date.now())
  })

  it('429 → conservée avec backoff planifié', async () => {
    const store = memoryStore()
    await store.put({ id: 'm-429', type: 'claim-create', method: 'POST', url: '/api/portail/claims', body: {}, createdAt: 0, retryCount: 0 })
    const fetcher = vi.fn(async () => new Response('{}', { status: 429 }))
    const now = 7_000_000
    const summary = await replayQueue({ store, fetcher, silent: true, now })
    expect(summary.kept).toBe(1)
    const [m] = await store.getAll()
    expect(m.retryCount).toBe(1)
    expect(m.nextRetryAt).toBeGreaterThanOrEqual(now + 3000)
  })

  it('abandon après MAX_RETRIES avec toast (non-silencieux)', async () => {
    const store = memoryStore()
    await store.put({
      id: 'm-abandon-toast', type: 'message-reply', method: 'POST', url: '/api/z', body: {},
      createdAt: 0, retryCount: MAX_RETRIES,
    })
    const fetcher = vi.fn(async () => new Response('{}', { status: 503 }))
    const summary = await replayQueue({ store, fetcher, now: 9_000_000 }) // non-silent
    expect(summary.abandoned).toBe(1)
    expect(toast.error).toHaveBeenCalledWith('Mutation abandonnée', expect.objectContaining({ description: expect.any(String) }))
    expect(await store.getAll()).toHaveLength(0)
  })

  it('succès non-silencieux → toast.success « Synchronisé »', async () => {
    const store = memoryStore()
    await enqueueMutation('notification-read-all', '/api/portail/notifications', { all: true }, { method: 'PATCH', silent: true, store })
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 }))
    const summary = await replayQueue({ store, fetcher }) // non-silent
    expect(summary.synced).toBe(1)
    expect(toast.success).toHaveBeenCalledWith('Synchronisé (1)', expect.objectContaining({ description: expect.any(String) }))
  })

  it('échec définitif 4xx non-silencieux → toast.error avec message serveur + log conflit', async () => {
    const store = memoryStore()
    await enqueueMutation('message-reply', '/api/portail/messages/t1', { body: 'x' }, { silent: true, store })
    const conflictLog = vi.fn(async () => new Response('{}', { status: 200 }))
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/offline/conflicts') return conflictLog(url, init)
      return new Response(JSON.stringify({ message: 'Horaire non autorisé' }), { status: 403 })
    })
    const summary = await replayQueue({ store, fetcher }) // non-silent
    expect(summary.definitiveFailures).toBe(1)
    expect(toast.error).toHaveBeenCalledWith('Échec définitif : Horaire non autorisé')
    expect(conflictLog).toHaveBeenCalledTimes(1)
    const logged = JSON.parse((conflictLog.mock.calls[0][1] as RequestInit).body as string)
    expect(logged.reason).toBe('definitive_403')
    expect(logged.retries).toBe(0)
  })
})

describe('listeners UI + initOfflineQueue (Phase 7.8)', () => {
  it('onQueueChange : listener appelé avec le résumé, désinscription efficace', async () => {
    const windowStub = { dispatchEvent: vi.fn(), addEventListener: vi.fn() }
    Object.defineProperty(globalThis, 'window', { value: windowStub, configurable: true, writable: true })

    const seen: (unknown)[] = []
    const unsub = onQueueChange((s) => seen.push(s))
    const store = memoryStore()
    await enqueueMutation('notification-read', '/api/n1', {}, { method: 'PATCH', silent: true, store })
    expect(seen.length).toBeGreaterThanOrEqual(1)
    expect(windowStub.dispatchEvent).toHaveBeenCalled()

    unsub()
    const before = seen.length
    await enqueueMutation('notification-read', '/api/n2', {}, { method: 'PATCH', silent: true, store })
    expect(seen.length).toBe(before) // plus notifié
  })

  it('listener défaillant → ignoré sans casser la queue', async () => {
    const windowStub = { dispatchEvent: vi.fn(), addEventListener: vi.fn() }
    Object.defineProperty(globalThis, 'window', { value: windowStub, configurable: true, writable: true })
    onQueueChange(() => {
      throw new Error('listener cassé')
    })
    const store = memoryStore()
    await expect(
      enqueueMutation('notification-read', '/api/n3', {}, { method: 'PATCH', silent: true, store }),
    ).resolves.toBeTruthy()
  })

  it('initOfflineQueue : hors ligne au boot → pas de replay planifié ; event online → replay', async () => {
    const windowStub = { dispatchEvent: vi.fn(), addEventListener: vi.fn() }
    Object.defineProperty(globalThis, 'window', { value: windowStub, configurable: true, writable: true })
    vi.stubGlobal('navigator', { onLine: false })

    const store = memoryStore()
    setQueueStore(store)
    await enqueueMutation('notification-read', '/api/offline-boot', {}, { method: 'PATCH', silent: true, store })

    initOfflineQueue() // hors ligne → pas de setTimeout de replay
    expect(windowStub.addEventListener).toHaveBeenCalledWith('online', expect.any(Function))

    // retour réseau : le handler déclenche replayQueue (fetcher défaut → fetch natif → échec → backoff)
    const onlineHandler = windowStub.addEventListener.mock.calls.find((c) => c[0] === 'online')![1] as () => void
    onlineHandler()
    await new Promise((r) => setTimeout(r, 10))
    const [m] = await store.getAll()
    expect(m.retryCount).toBe(1) // replay tenté, réseau toujours indisponible → backoff
  })

  it('initOfflineQueue : en ligne au boot → replay planifié après 2 s', async () => {
    vi.useFakeTimers()
    try {
      const windowStub = { dispatchEvent: vi.fn(), addEventListener: vi.fn() }
      Object.defineProperty(globalThis, 'window', { value: windowStub, configurable: true, writable: true })
      vi.stubGlobal('navigator', { onLine: true })
      const store = memoryStore()
      setQueueStore(store)
      await store.put({ id: 'm-boot', type: 'claim-create', method: 'POST', url: '/api/portail/claims', body: {}, createdAt: 0, retryCount: 0 })
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {})

      initOfflineQueue()
      // advance le setTimeout(2000) → replayQueue exécutée → fetch natif échoue → backoff
      await vi.advanceTimersByTimeAsync(2000)
      const [m] = await store.getAll()
      expect(m.retryCount).toBe(1)
      expect(spy.mock.calls.flat().join(' ')).not.toContain('unhandled')
      spy.mockRestore()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('cachedFetch — cache IndexedDB par défaut (Phase 7.8)', () => {
  it('succès → cache rempli via IndexedDB ; réseau KO ensuite → stale depuis le cache', async () => {
    installFakeIdb()
    setQueueStore(null)
    const fetcher = vi.fn()
      .mockImplementationOnce(async () => new Response(JSON.stringify({ ok: 1, items: ['a'] }), { status: 200 }))
      .mockImplementationOnce(async () => {
        throw new TypeError('fetch failed')
      })
    const r1 = await cachedFetch<{ ok: number; items: string[] }>('/api/portail/quotes', undefined, { cacheKey: 'cache-idb-1', fetcher })
    expect(r1.stale).toBe(false)
    expect(r1.data.items).toEqual(['a'])

    const r2 = await cachedFetch<{ ok: number; items: string[] }>('/api/portail/quotes', undefined, { cacheKey: 'cache-idb-1', fetcher })
    expect(r2.stale).toBe(true)
    expect(r2.data.items).toEqual(['a'])
  })

  it('jamais mis en cache → OfflineNoCacheError', async () => {
    installFakeIdb()
    const fetcher = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(cachedFetch('/api/x', undefined, { cacheKey: 'cache-idb-miss', fetcher })).rejects.toMatchObject({
      name: 'OfflineNoCacheError',
      message: 'Pas de connexion — aucune donnée en cache',
    })
  })
})
