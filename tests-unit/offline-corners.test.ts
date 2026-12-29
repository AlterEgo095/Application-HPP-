/**
 * Phase 7.8 — coins restants de hpp-offline :
 * - fallback mémoire du store par défaut (IndexedDB totalement absent sous Node),
 * - cacheGet en échec (IndexedDB présent mais transaction KO) → OfflineNoCacheError,
 * - génération d'id de mutation sans crypto.randomUUID (navigateurs très anciens).
 * Aucun appel réseau : URL relatives → fetch natif lève ; fetchers injectés ailleurs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  cachedFetch,
  enqueueMutation,
  getQueueStore,
  pendingMutationsCount,
  replayQueue,
  setQueueStore,
  OfflineNoCacheError,
  type QueueStore,
} from '@/lib/hpp-offline'

// Fake IndexedDB minimal — open OK, transaction qui lève (cacheGet → catch interne)
function installFakeIdbFailTx() {
  const idb = {
    open: () => {
      const req: { result: unknown; onupgradeneeded?: (() => void) | null; onsuccess?: (() => void) | null } = {
        result: null, onupgradeneeded: null, onsuccess: null,
      }
      setTimeout(() => {
        req.result = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          transaction: () => {
            throw new Error('transaction échouée')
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

afterEach(() => {
  setQueueStore(null)
  delete (globalThis as { indexedDB?: unknown }).indexedDB
  delete (globalThis as { crypto?: unknown }).crypto
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('hpp-offline — fallback mémoire pur (Phase 7.8)', () => {
  it('store par défaut sans IndexedDB : put/getAll/delete en mémoire + id sans randomUUID', async () => {
    vi.stubGlobal('crypto', {}) // randomUUID absent → fallback `m-<ts>-<rand>`
    setQueueStore(null) // reset du singleton — makeIdbQueueStore prend la branche mémoire
    const id = await enqueueMutation('notification-read', '/api/portail/notifications/x', { read: true }, { silent: true })
    expect(id).toMatch(/^m-\d+-/)
    expect(await pendingMutationsCount()).toBe(1)
    const all = await getQueueStore().getAll()
    expect(all).toHaveLength(1)
    expect(all[0].id).toBe(id)
    await getQueueStore().delete(id)
    expect(await pendingMutationsCount()).toBe(0)
  })

  it('crypto.randomUUID présent → id UUID standard', async () => {
    setQueueStore(null)
    const id = await enqueueMutation('claim-create', '/api/portail/claims', {}, { silent: true })
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    await getQueueStore().delete(id)
  })
})

describe('hpp-offline — cacheGet en échec (Phase 7.8)', () => {
  it('IndexedDB ouvert mais transaction KO → cache indisponible → OfflineNoCacheError', async () => {
    installFakeIdbFailTx()
    const fetcher = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(cachedFetch('/api/portail/quotes', undefined, { cacheKey: 'failtx-78', fetcher })).rejects.toMatchObject({
      name: 'OfflineNoCacheError',
      message: 'Pas de connexion — aucune donnée en cache',
    })
  })

  it('OfflineNoCacheError est instanceof Error avec nom dédié', () => {
    const e = new OfflineNoCacheError()
    expect(e).toBeInstanceOf(Error)
    expect(e.name).toBe('OfflineNoCacheError')
    expect(e.message).toBe('Pas de connexion — aucune donnée en cache')
  })
})

describe('hpp-offline — replayQueue : nextRetryAt futur (Phase 7.8)', () => {
  it('mutation dont le backoff n\u2019est pas encore échu → conservée sans fetch', async () => {
    const store: QueueStore = {
      async getAll() {
        return [
          { id: 'm-later', type: 'message-reply', method: 'POST', url: '/api/x', body: {}, createdAt: 0, retryCount: 1, nextRetryAt: 9_999_999_999 },
        ]
      },
      async put() { /* no-op */ },
      async delete() { /* no-op */ },
    }
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 }))
    const summary = await replayQueue({ store, fetcher, now: 1_000_000, silent: true })
    expect(summary.kept).toBe(1)
    expect(fetcher).not.toHaveBeenCalled()
  })
})
