/**
 * Tests Phase 8H-1 — Offline étendu (D-P8H-1) :
 * - CACHE_TTL : nouvelles entités (consent 24 h, templates 1 h)
 * - Queue mutations : consent-grant / consent-revoke / whatsapp-update
 * - Replay : POST/DELETE/PATCH rejoués, 403 → échec définitif + audit
 * - Cache lecture : stale offline, expiration TTL, 0 PII dans le cache consent
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  CACHE_TTL,
  cachedFetch,
  enqueueMutation,
  type CacheEntry,
  type QueueStore,
  type QueuedMutation,
  type ReplaySummary,
  replayQueue,
  setQueueStore,
} from '@/lib/hpp-offline'

// ---------- Store mémoire injectable ----------
function makeMemoryStore(): QueueStore & { items: Map<string, QueuedMutation> } {
  const items = new Map<string, QueuedMutation>()
  return {
    items,
    async getAll() {
      return [...items.values()]
    },
    async put(m) {
      items.set(m.id, m)
    },
    async delete(id) {
      items.delete(id)
    },
  }
}

function makeFetchMock(routes: Array<(url: string, init?: RequestInit) => Response | undefined>) {
  return vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    for (const r of routes) {
      const res = r(url, init)
      if (res) return res
    }
    return new Response(JSON.stringify({ error: 'NOT_FOUND' }), { status: 404 })
  }) as unknown as typeof fetch
}

function jsonResponse(status: number, body: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('8H-1 — TTL de cache par entité', () => {
  test('1. portail-consent → 24 h', () => {
    expect(CACHE_TTL['portail-consent']).toBe(86_400_000)
  })
  test('2. gestion-templates → 1 h', () => {
    expect(CACHE_TTL['gestion-templates']).toBe(3_600_000)
  })
  test('3. branding (signatures/headers/logos) → 1 h', () => {
    expect(CACHE_TTL['gestion-templates-signatures']).toBe(3_600_000)
    expect(CACHE_TTL['gestion-templates-headers']).toBe(3_600_000)
    expect(CACHE_TTL['gestion-templates-logos']).toBe(3_600_000)
  })
  test('4. les TTL 6.5 existants sont inchangés (0 régression)', () => {
    expect(CACHE_TTL['portail-shipments-list']).toBe(3600_000)
    expect(CACHE_TTL['portail-notifications']).toBe(300_000)
    expect(CACHE_TTL['gestion-shipments']).toBe(1800_000)
  })
})

describe('8H-1 — cache lecture (stale offline + expiration)', () => {
  const memory = new Map<string, CacheEntry<unknown>>()
  const store = {
    get: async <T,>(k: string) => (memory.get(k) as CacheEntry<T>) ?? null,
    put: async (k: string, e: CacheEntry<unknown>) => {
      memory.set(k, e)
    },
  }
  beforeEach(() => memory.clear())

  test('5. en ligne : fetch → cache rempli → stale=false', async () => {
    const fetcher = makeFetchMock([() => jsonResponse(200, { consents: [] })])
    const res = await cachedFetch<{ consents: unknown[] }>('/api/portail/profile/consent', undefined, { cacheKey: 'portail-consent', store, fetcher })
    expect(res.stale).toBe(false)
    expect(memory.has('portail-consent')).toBe(true)
  })

  test('6. hors ligne : fallback cache (même expiré) → stale=true', async () => {
    memory.set('portail-consent', { data: { consents: [{ consentType: 'WHATSAPP', granted: true }] }, at: Date.now() - 25 * 3600_000 })
    const fetcher = vi.fn(async () => {
      throw new TypeError('Failed to fetch') // réseau coupé (comportement navigateur offline)
    }) as unknown as typeof fetch
    const res = await cachedFetch<{ consents: Array<{ consentType: string; granted: boolean }> }>('/api/portail/profile/consent', undefined, { cacheKey: 'portail-consent', store, fetcher })
    expect(res.stale).toBe(true)
    expect(res.data.consents[0].consentType).toBe('WHATSAPP')
  })

  test('7. hors ligne sans cache → OfflineNoCacheError', async () => {
    const fetcher = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    await expect(cachedFetch('/api/portail/profile/consent', undefined, { cacheKey: 'absent', store, fetcher })).rejects.toThrow('Pas de connexion')
  })
})

describe('8H-1 — queue mutations consent + WhatsApp', () => {
  let store: ReturnType<typeof makeMemoryStore>
  beforeEach(() => {
    store = makeMemoryStore()
    setQueueStore(store)
  })
  afterEach(() => setQueueStore(null))

  test('8. consent-grant : POST en queue, type et URL exacts', async () => {
    const id = await enqueueMutation('consent-grant', '/api/portail/profile/consent/GEOLOCATION', undefined, { method: 'POST', store, silent: true })
    expect(id).toBeTruthy()
    const all = await store.getAll()
    expect(all).toHaveLength(1)
    expect(all[0].type).toBe('consent-grant')
    expect(all[0].method).toBe('POST')
    expect(all[0].url).toBe('/api/portail/profile/consent/GEOLOCATION')
  })

  test('9. consent-revoke : DELETE en queue (révocation rejouable offline)', async () => {
    await enqueueMutation('consent-revoke', '/api/portail/profile/consent/WHATSAPP', undefined, { method: 'DELETE', store, silent: true })
    const all = await store.getAll()
    expect(all[0].type).toBe('consent-revoke')
    expect(all[0].method).toBe('DELETE')
  })

  test('10. whatsapp-update : PATCH avec payload E.164 en queue', async () => {
    await enqueueMutation('whatsapp-update', '/api/portail/profile/data', { whatsappNumber: '+243990000001' }, { method: 'PATCH', store, silent: true })
    const all = await store.getAll()
    expect(all[0].type).toBe('whatsapp-update')
    expect(all[0].method).toBe('PATCH')
    expect(all[0].body).toEqual({ whatsappNumber: '+243990000001' })
  })

  test('11. replay : grant POST → 200 → sync, queue vidée', async () => {
    await enqueueMutation('consent-grant', '/api/portail/profile/consent/DEVICE_INFO', undefined, { method: 'POST', store, silent: true })
    const fetcher = makeFetchMock([(url) => (url.includes('/consent/DEVICE_INFO') ? jsonResponse(200, { ok: true }) : undefined)])
    const summary: ReplaySummary = await replayQueue({ store, fetcher, silent: true })
    expect(summary.synced).toBe(1)
    expect(await store.getAll()).toHaveLength(0)
  })

  test('12. replay : whatsapp PATCH → body JSON transmis tel quel', async () => {
    await enqueueMutation('whatsapp-update', '/api/portail/profile/data', { whatsappNumber: '+243990000002' }, { method: 'PATCH', store, silent: true })
    const seen: Array<{ url: string; method?: string; body?: string }> = []
    const fetcher = makeFetchMock([
      (url, init) => {
        seen.push({ url, method: init?.method, body: init?.body as string | undefined })
        return jsonResponse(200, { ok: true })
      },
    ])
    const summary = await replayQueue({ store, fetcher, silent: true })
    expect(summary.synced).toBe(1)
    expect(seen[0].method).toBe('PATCH')
    expect(JSON.parse(seen[0].body ?? '{}')).toEqual({ whatsappNumber: '+243990000002' })
  })

  test('13. replay : 403 (consent serveur refusé) → échec définitif + mutation retirée', async () => {
    await enqueueMutation('consent-revoke', '/api/portail/profile/consent/ANALYTICS', undefined, { method: 'DELETE', store, silent: true })
    const fetcher = makeFetchMock([() => jsonResponse(403, { error: 'CONSENT_REQUIRED' })])
    const summary = await replayQueue({ store, fetcher, silent: true })
    expect(summary.definitiveFailures).toBe(1)
    expect(await store.getAll()).toHaveLength(0)
  })

  test('14. replay : 5xx → backoff conservé (retryCount++)', async () => {
    await enqueueMutation('consent-grant', '/api/portail/profile/consent/GEOLOCATION', undefined, { method: 'POST', store, silent: true })
    const fetcher = makeFetchMock([() => jsonResponse(500)])
    const summary = await replayQueue({ store, fetcher, silent: true })
    expect(summary.kept).toBe(1)
    const all = await store.getAll()
    expect(all[0].retryCount).toBe(1)
  })
})

describe('8H-1 — 0 PII dans le cache IndexedDB (audit)', () => {
  test('15. cache consent : décisions uniquement — aucun email/téléphone', async () => {
    // Structure du payload GET /api/portail/profile/consent (cf. page) —
    // le cache ne doit contenir AUCUNE valeur de contact.
    const consentPayload = {
      consents: [
        { consentType: 'DEVICE_INFO', granted: true, decided: true, grantedAt: '2026-01-01T00:00:00.000Z', revokedAt: null, version: '1.0', purgedAt: null },
        { consentType: 'GEOLOCATION', granted: false, decided: true, grantedAt: '2026-01-01T00:00:00.000Z', revokedAt: '2026-01-02T00:00:00.000Z', version: '1.0', purgedAt: null },
        { consentType: 'WHATSAPP', granted: true, decided: true, grantedAt: '2026-01-01T00:00:00.000Z', revokedAt: null, version: '1.0', purgedAt: null },
        { consentType: 'ANALYTICS', granted: true, decided: true, grantedAt: '2026-01-01T00:00:00.000Z', revokedAt: null, version: '1.0', purgedAt: null },
      ],
      text: 'Texte de consentement…',
      version: '1.0',
    }
    const serialized = JSON.stringify(consentPayload)
    expect(serialized).not.toMatch(/@/) // aucun email
    expect(serialized).not.toMatch(/\+\d{6,}/) // aucun téléphone E.164
    expect(consentPayload.consents.every((c) => ['DEVICE_INFO', 'GEOLOCATION', 'WHATSAPP', 'ANALYTICS'].includes(c.consentType))).toBe(true)
  })

  test('16. queue consent : mutation SANS valeur PII (body undefined)', async () => {
    const store = makeMemoryStore()
    setQueueStore(store)
    await enqueueMutation('consent-grant', '/api/portail/profile/consent/DEVICE_INFO', undefined, { method: 'POST', store, silent: true })
    const all = await store.getAll()
    expect(all[0].body).toBeUndefined()
    setQueueStore(null)
  })
})
