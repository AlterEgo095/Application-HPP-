/**
 * Phase 6.5 (Gap 4) — Offline queue :
 * enqueue + replay succès, échec définitif (4xx), backoff 5xx/429, abandon après 5 retries,
 * conflit 409 → last-write-wins + AuditLog OFFLINE_CONFLICT, cachedFetch (cache + OfflineNoCacheError).
 * Store mémoire injecté (IndexedDB absent sous Node) + fetcher factice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  enqueueMutation,
  getQueueStore,
  setQueueStore,
  replayQueue,
  pendingMutationsCount,
  MAX_RETRIES,
  cachedFetch,
  OfflineNoCacheError,
  type QueuedMutation,
  type QueueStore,
} from '@/lib/hpp-offline'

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

let store: ReturnType<typeof memoryStore>

beforeEach(() => {
  store = memoryStore()
  setQueueStore(store)
})

afterEach(() => {
  setQueueStore(null)
  vi.restoreAllMocks()
})

describe('Queue mutations', () => {
  it('enqueue + replay 200 → supprimée de la queue + résumé synced', async () => {
    await enqueueMutation('notification-read-all', '/api/portail/notifications', { all: true }, { method: 'PATCH', silent: true, store })
    expect(await pendingMutationsCount()).toBe(1)

    const fetcher = vi.fn(async () => new Response('{}', { status: 200 }))
    const summary = await replayQueue({ store, fetcher, silent: true })
    expect(summary.synced).toBe(1)
    expect(await pendingMutationsCount()).toBe(0)
    expect(fetcher).toHaveBeenCalledWith(
      '/api/portail/notifications',
      expect.objectContaining({ method: 'PATCH', headers: expect.objectContaining({ 'X-HPP-Offline-Replay': '1' }) }),
    )
  })

  it('échec définitif 4xx (403) → supprimée + definitiveFailures', async () => {
    await enqueueMutation('message-reply', '/api/portail/messages/t1', { body: 'x' }, { silent: true, store })
    const fetcher = vi.fn(async () => new Response('{"message":"hors périmètre"}', { status: 403 }))
    const summary = await replayQueue({ store, fetcher, silent: true })
    expect(summary.definitiveFailures).toBe(1)
    expect(await pendingMutationsCount()).toBe(0)
  })

  it('5xx → conservée + backoff exponentiel (nextRetryAt planifié)', async () => {
    await enqueueMutation('claim-create', '/api/portail/claims', { subject: 'x' }, { silent: true, store })
    const fetcher = vi.fn(async () => new Response('{}', { status: 500 }))
    const summary = await replayQueue({ store, fetcher, silent: true, now: 1_000_000 })
    expect(summary.kept).toBe(1)
    const [m] = await store.getAll()
    expect(m.retryCount).toBe(1)
    // backoff 3s pour la 1re retry (calé sur now du replay)
    expect(m.nextRetryAt).toBeGreaterThanOrEqual(1_000_000 + 3_000)
    expect(m.nextRetryAt).toBeLessThanOrEqual(1_000_000 + 3_100)
  })

  it('backoff croissant 3s → 10s → 30s → 60s', async () => {
    const expected = [3, 10, 30, 60]
    let m: QueuedMutation = {
      id: 'm-backoff', type: 'shipment-transition', method: 'POST', url: '/api/gestion/shipments/x/transition',
      body: {}, createdAt: 0, retryCount: 0,
    }
    await store.put(m)
    const fetcher = vi.fn(async () => new Response('{}', { status: 503 }))
    for (let i = 0; i < 4; i++) {
      const now = 5_000_000 + i * 120_000 // avance au-delà du nextRetryAt précédent
      await replayQueue({ store, fetcher, silent: true, now })
      const [current] = await store.getAll()
      const delta = current.nextRetryAt! - now
      expect(delta).toBeGreaterThanOrEqual(expected[i] * 1000)
      expect(delta).toBeLessThanOrEqual(expected[i] * 1000 + 200)
      m = current
    }
    expect(m.retryCount).toBe(4)
  })

  it('retryCount > 5 → abandonnée (supprimée)', async () => {
    await store.put({
      id: 'm-abandon', type: 'notification-read', method: 'PATCH', url: '/api/portail/notifications/n1',
      body: {}, createdAt: 0, retryCount: MAX_RETRIES, // déjà 5 retries
    })
    const fetcher = vi.fn(async () => new Response('{}', { status: 502 }))
    const summary = await replayQueue({ store, fetcher, silent: true, now: 10_000_000 })
    expect(summary.abandoned).toBe(1)
    expect(await pendingMutationsCount()).toBe(0)
  })

  it('429 → conservée (retry au prochain online)', async () => {
    await enqueueMutation('notification-read', '/api/x', {}, { method: 'PATCH', silent: true, store })
    const fetcher = vi.fn(async () => new Response('{}', { status: 429 }))
    const summary = await replayQueue({ store, fetcher, silent: true, now: 2_000_000 })
    expect(summary.kept).toBe(1)
    expect(await pendingMutationsCount()).toBe(1)
  })

  it('conflit 409 → last-write-wins (mutation supprimée) + AuditLog OFFLINE_CONFLICT', async () => {
    await enqueueMutation('shipment-transition', '/api/gestion/shipments/s1/transition', { to: 'CUSTOMS' }, { silent: true, store })
    const conflictLog = vi.fn(async (_url: string, init?: RequestInit) => new Response('{}', { status: 200 }))
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/offline/conflicts') return conflictLog(url, init)
      return new Response('{}', { status: 409 })
    })
    const summary = await replayQueue({ store, fetcher, silent: true })
    expect(summary.definitiveFailures).toBe(1)
    expect(await pendingMutationsCount()).toBe(0)
    expect(conflictLog).toHaveBeenCalled()
    const logged = JSON.parse((conflictLog.mock.calls[0][1] as RequestInit).body as string)
    expect(logged.reason).toBe('conflict_409')
    expect(logged.mutationType).toBe('shipment-transition')
  })

  it('nextRetryAt futur → ignorée au replay (kept)', async () => {
    await store.put({
      id: 'm-future', type: 'claim-create', method: 'POST', url: '/api/portail/claims',
      body: {}, createdAt: 0, retryCount: 1, nextRetryAt: Date.now() + 60_000,
    })
    const fetcher = vi.fn()
    const summary = await replayQueue({ store, fetcher, silent: true })
    expect(summary.kept).toBe(1)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('reseau coupé (fetch throw) → conservée + backoff', async () => {
    await enqueueMutation('message-reply', '/api/y', { body: 'x' }, { silent: true, store })
    const fetcher = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    const summary = await replayQueue({ store, fetcher, silent: true, now: 3_000_000 })
    expect(summary.kept).toBe(1)
    const [m] = await store.getAll()
    expect(m.retryCount).toBe(1)
  })
})

describe('cachedFetch (cache lecture offline)', () => {
  const cacheRows = new Map<string, unknown>()
  const fakeStore = {
    async get<T>(k: string) {
      return (cacheRows.get(k) as { data: T; at: number }) ?? null
    },
    async put(k: string, e: unknown) {
      cacheRows.set(k, e)
    },
  }

  it('succès réseau → data + cache rempli + stale: false', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ items: [1, 2] }), { status: 200 }))
    const r = await cachedFetch<{ items: number[] }>('/api/portail/quotes', undefined, { cacheKey: 'k1', fetcher, store: fakeStore as never })
    expect(r.data.items).toEqual([1, 2])
    expect(r.stale).toBe(false)
    expect(cacheRows.has('k1')).toBe(true)
  })

  it('réseau KO + cache présent → données cachées (stale: true)', async () => {
    cacheRows.set('k2', { data: { items: ['cache'] }, at: Date.now() - 3600_000 })
    const fetcher = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    const r = await cachedFetch<{ items: string[] }>('/api/portail/quotes', undefined, { cacheKey: 'k2', fetcher, store: fakeStore as never })
    expect(r.data.items).toEqual(['cache'])
    expect(r.stale).toBe(true)
  })

  it('réseau KO sans cache → OfflineNoCacheError "aucune donnée en cache"', async () => {
    const fetcher = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(cachedFetch('/api/x', undefined, { cacheKey: 'k3', fetcher, store: fakeStore as never })).rejects.toBeInstanceOf(
      OfflineNoCacheError,
    )
  })

  it('réponse 4xx en ligne → erreur (jamais de cache d\u2019erreurs)', async () => {
    const fetcher = vi.fn(async () => new Response('{"error":"x"}', { status: 403 }))
    await expect(cachedFetch('/api/x', undefined, { cacheKey: 'k4', fetcher, store: fakeStore as never })).rejects.not.toBeInstanceOf(
      OfflineNoCacheError,
    )
    expect(cacheRows.has('k4')).toBe(false)
  })
})
