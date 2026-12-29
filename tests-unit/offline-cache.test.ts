/**
 * Phase 7.8 — coverage hpp-offline-cache (cache IndexedDB liste clients) :
 * happy path via fake IndexedDB en mémoire, résilience (IndexedDB absent →
 * silent no-op / null), comportement best-effort sans exception.
 * Module 'use client' — IndexedDB absent sous Node → stub global injecté.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cacheClientsList, readClientsCache } from '@/lib/hpp-offline-cache'

// Fake IndexedDB minimal (mêmes primitives que le module : open/onupgradeneeded/
// transaction/objectStore.put/get/oncomplete/onsuccess/close)
function installFakeIdb(opts?: { failOpen?: boolean; failTx?: boolean }) {
  const stores = new Map<string, Map<string, unknown>>()
  const idb = {
    open: (_name: string, _version?: number) => {
      if (opts?.failOpen) throw new Error('IndexedDB indisponible')
      const req: { result: unknown; onupgradeneeded?: (() => void) | null; onsuccess?: (() => void) | null; onerror?: (() => void) | null } = {
        result: null, onupgradeneeded: null, onsuccess: null, onerror: null,
      }
      setTimeout(() => {
        req.result = {
          objectStoreNames: { contains: (s: string) => stores.has(s) },
          createObjectStore: (s: string) => {
            stores.set(s, new Map())
          },
          transaction: (storeName: string, _mode?: string) => {
            if (opts?.failTx) throw new Error('transaction échouée')
            const st = stores.get(storeName) ?? new Map<string, unknown>()
            stores.set(storeName, st)
            const objStore = {
              put: (value: unknown, key?: string) => {
                const r: { result?: unknown; onsuccess?: (() => void) | null; onerror?: (() => void) | null } = {}
                setTimeout(() => {
                  st.set(key as string, value)
                  r.onsuccess?.()
                }, 0)
                return r
              },
              get: (key: string) => {
                const r: { result?: unknown; onsuccess?: (() => void) | null; onerror?: (() => void) | null } = {}
                setTimeout(() => {
                  r.result = st.get(key) ?? null
                  r.onsuccess?.()
                }, 0)
                return r
              },
            }
            const tx: { objectStore: () => typeof objStore; oncomplete?: (() => void) | null; onerror?: (() => void) | null } = {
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

beforeEach(() => {
  delete (globalThis as { indexedDB?: unknown }).indexedDB
})

afterEach(() => {
  delete (globalThis as { indexedDB?: unknown }).indexedDB
})

describe('cacheClientsList / readClientsCache — IndexedDB absent (Node) (Phase 7.8)', () => {
  it('écriture → no-op silencieux ; lecture → null (best-effort)', async () => {
    await expect(cacheClientsList([{ id: 'c1' }])).resolves.toBeUndefined()
    await expect(readClientsCache()).resolves.toBeNull()
  })
})

describe('cacheClientsList / readClientsCache — fake IndexedDB (Phase 7.8)', () => {
  it('roundtrip : écriture puis lecture du snapshot { items, at }', async () => {
    installFakeIdb()
    const items = [{ id: 'c1', name: 'Client 1' }, { id: 'c2', name: 'Client 2' }]
    await cacheClientsList(items)
    const snap = await readClientsCache()
    expect(snap).not.toBeNull()
    expect(snap!.items).toEqual(items)
    expect(snap!.at).toBeLessThanOrEqual(Date.now())
    expect(snap!.at).toBeGreaterThan(Date.now() - 10_000)
  })

  it('écrasement : le dernier snapshot gagne (clé unique first20)', async () => {
    installFakeIdb()
    await cacheClientsList([{ v: 1 }])
    await cacheClientsList([{ v: 2 }])
    const snap = await readClientsCache()
    expect(snap!.items).toEqual([{ v: 2 }])
  })

  it('cache vide (jamais écrit) → null', async () => {
    installFakeIdb()
    await expect(readClientsCache()).resolves.toBeNull()
  })

  it('échec IndexedDB à l’open → aucune exception (cache best-effort)', async () => {
    installFakeIdb({ failOpen: true })
    await expect(cacheClientsList([{ v: 1 }])).resolves.toBeUndefined()
    await expect(readClientsCache()).resolves.toBeNull()
  })

  it('échec transaction → lecture null, écriture silencieuse', async () => {
    installFakeIdb({ failTx: true })
    await expect(cacheClientsList([{ v: 1 }])).resolves.toBeUndefined()
    await expect(readClientsCache()).resolves.toBeNull()
  })
})
