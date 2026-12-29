'use client'

/**
 * Offline complet (Phase 6.5, D19 — contexte RDC réseau faible).
 *
 * 1) CACHE LECTURE : cachedFetch<T>() — network-first, fallback IndexedDB (TTL par route).
 *    Offline sans cache → erreur explicite "Pas de connexion — aucune donnée en cache".
 * 2) QUEUE ÉCRITURE : enqueueMutation() → IndexedDB → replayQueue() sur retour réseau
 *    + au boot. Backoff exponentiel 3s/10s/30s/60s, abandon après 5 retries.
 *    Résolution de conflit : last-write-wins (le serveur gagne) — conflit 409 journalisé
 *    (AuditLog OFFLINE_CONFLICT via /api/offline/conflicts).
 *
 * Abstraction de stockage injectable → testable sous Node (vitest, IndexedDB absent).
 */
import { toast } from 'sonner'

// ---------- Types ----------

export type MutationType =
  | 'notification-read'
  | 'notification-read-all'
  | 'message-reply'
  | 'shipment-transition'
  | 'claim-create'
  // Phase 8H-1 (D-P8H-1) : mutations offline étendues
  | 'consent-grant'
  | 'consent-revoke'
  | 'whatsapp-update'
  | 'mass-message'

export interface QueuedMutation {
  id: string
  type: MutationType
  method: 'POST' | 'PATCH' | 'DELETE'
  url: string
  body: unknown
  createdAt: number
  retryCount: number
  nextRetryAt?: number
}

export interface ReplaySummary {
  synced: number
  definitiveFailures: number
  kept: number
  abandoned: number
}

export interface QueueStore {
  getAll(): Promise<QueuedMutation[]>
  put(m: QueuedMutation): Promise<void>
  delete(id: string): Promise<void>
}

// ---------- IndexedDB (browser) + fallback mémoire (tests/SSR) ----------

const DB_NAME = 'hpp-app'
const QUEUE_STORE = 'hpp-offline-queue'
const CACHE_STORE = 'hpp-cache'
const DB_VERSION = 1

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(QUEUE_STORE)) req.result.createObjectStore(QUEUE_STORE, { keyPath: 'id' })
      if (!req.result.objectStoreNames.contains(CACHE_STORE)) req.result.createObjectStore(CACHE_STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** Store IndexedDB ; fallback mémoire si indexedDB indisponible (Node/tests). */
function makeIdbQueueStore(): QueueStore {
  let memory = new Map<string, QueuedMutation>() // fallback si IndexedDB échoue
  const useMemory = typeof indexedDB === 'undefined'
  return {
    async getAll() {
      if (useMemory) return [...memory.values()]
      try {
        const db = await openDb()
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(QUEUE_STORE, 'readonly')
          const req = tx.objectStore(QUEUE_STORE).getAll()
          req.onsuccess = () => resolve(req.result as QueuedMutation[])
          req.onerror = () => reject(req.error)
        })
      } catch {
        return [...memory.values()]
      }
    },
    async put(m) {
      if (useMemory) {
        memory.set(m.id, m)
        return
      }
      try {
        const db = await openDb()
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(QUEUE_STORE, 'readwrite')
          tx.objectStore(QUEUE_STORE).put(m)
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        })
      } catch {
        memory.set(m.id, m)
      }
    },
    async delete(id) {
      memory.delete(id)
      if (useMemory) return
      try {
        const db = await openDb()
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(QUEUE_STORE, 'readwrite')
          tx.objectStore(QUEUE_STORE).delete(id)
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        })
      } catch {
        // no-op
      }
    },
  }
}

let defaultStore: QueueStore | null = null
export function getQueueStore(): QueueStore {
  if (!defaultStore) defaultStore = makeIdbQueueStore()
  return defaultStore
}
export function setQueueStore(s: QueueStore | null) {
  defaultStore = s // tests : injection mémoire
}

// ---------- Cache lecture (TTL) ----------

export interface CacheEntry<T> {
  data: T
  at: number
}

export interface CachedResult<T> {
  data: T
  stale: boolean // true = données issues du cache hors ligne
}

/** TTL par page (mission §4.2) + extensions 8H-1 (D-P8H-1). */
export const CACHE_TTL: Record<string, number> = {
  'portail-shipments-list': 3600_000,
  'portail-shipment-detail': 3600_000,
  'portail-quotes': 1800_000,
  'portail-invoices': 1800_000,
  'portail-messages-list': 900_000,
  'portail-messages-thread': 900_000,
  'portail-notifications': 300_000,
  'gestion-shipments': 1800_000,
  // 8H-1 : consentement (décisions uniquement — 0 PII), templates et branding
  'portail-consent': 86_400_000, // 24 h — décisions grant/revoke, version texte
  'gestion-templates': 3_600_000, // 1 h — templates document
  'gestion-templates-signatures': 3_600_000, // 1 h
  'gestion-templates-headers': 3_600_000, // 1 h
  'gestion-templates-logos': 3_600_000, // 1 h
}

async function cachePut(key: string, entry: CacheEntry<unknown>): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  try {
    const db = await openDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite')
      tx.objectStore(CACHE_STORE).put(entry, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    // cache best-effort
  }
}

async function cacheGet<T>(key: string): Promise<CacheEntry<T> | null> {
  if (typeof indexedDB === 'undefined') return null
  try {
    const db = await openDb()
    return await new Promise<CacheEntry<T> | null>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readonly')
      const req = tx.objectStore(CACHE_STORE).get(key)
      req.onsuccess = () => resolve((req.result as CacheEntry<T>) ?? null)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return null
  }
}

export class OfflineNoCacheError extends Error {
  constructor() {
    super('Pas de connexion — aucune donnée en cache')
    this.name = 'OfflineNoCacheError'
  }
}

/**
 * cachedFetch — network-first avec fallback cache TTL.
 * En ligne : fetch → cache → { data, stale: false }. Réponses 4xx/5xx → throw (pas de cache d'erreurs).
 * Hors ligne : cache si présent (même expiré) → { data, stale: true } ; sinon OfflineNoCacheError.
 */
export async function cachedFetch<T>(
  url: string,
  init?: RequestInit,
  opts?: { cacheKey?: string; fetcher?: typeof fetch; store?: { get: <U>(k: string) => Promise<CacheEntry<U> | null>; put: (k: string, e: CacheEntry<unknown>) => Promise<void> } },
): Promise<CachedResult<T>> {
  const key = opts?.cacheKey ?? url
  const doFetch = opts?.fetcher ?? ((u: string, i?: RequestInit) => fetch(u, i))
  try {
    const res = await doFetch(url, init)
    if (!res.ok) {
      // Erreur HTTP (réponse reçue) → propager telle quelle, JAMAIS de fallback cache
      const err = new Error(`HTTP ${res.status}`) as Error & { hppHttpError?: number }
      err.hppHttpError = res.status
      throw err
    }
    const data = (await res.json()) as T
    await (opts?.store ? opts.store.put(key, { data, at: Date.now() }) : cachePut(key, { data, at: Date.now() }))
    return { data, stale: false }
  } catch (err) {
    if (err instanceof OfflineNoCacheError) throw err
    if ((err as { hppHttpError?: number }).hppHttpError) throw err // erreur serveur explicite → pas offline
    const entry = opts?.store ? await opts.store.get<T>(key) : await cacheGet<T>(key)
    if (entry) return { data: entry.data, stale: true }
    throw new OfflineNoCacheError()
  }
}

// ---------- Queue mutations ----------

const BACKOFF_SECONDS = [3, 10, 30, 60]
export const MAX_RETRIES = 5

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export interface EnqueueOptions {
  store?: QueueStore
  silent?: boolean // pas de toast (tests)
}

/** Met une mutation en file d'attente (offline) + toast d'information. */
export async function enqueueMutation(
  type: MutationType,
  url: string,
  body: unknown,
  opts?: { method?: 'POST' | 'PATCH' | 'DELETE' } & EnqueueOptions,
): Promise<string> {
  const mutation: QueuedMutation = {
    id: newId(),
    type,
    method: opts?.method ?? 'POST',
    url,
    body,
    createdAt: Date.now(),
    retryCount: 0,
  }
  await (opts?.store ?? getQueueStore()).put(mutation)
  if (!opts?.silent) toast('Action enregistrée', { description: 'Synchronisation automatique au retour du réseau.', icon: '⏳' })
  notifyQueueListeners()
  return mutation.id
}

/** Execute la requête d'une mutation (fetcher injectable pour tests). */
function defaultFetcher(): typeof fetch | null {
  return typeof fetch === 'function' ? fetch : null
}

/**
 * replayQueue — rejoue les mutations en attente.
 * - 2xx            → supprimée (synchronisée)
 * - 4xx (≠429, ≠409 géré à part) → supprimée + échec définitif (raison affichée)
 * - 409 conflit    → serveur gagne (last-write-wins) → supprimée + AuditLog OFFLINE_CONFLICT
 * - 5xx / 429 / réseau → conservée + backoff ; retryCount > 5 → abandonnée
 */
export async function replayQueue(opts?: { store?: QueueStore; fetcher?: typeof fetch | null; now?: number; silent?: boolean }): Promise<ReplaySummary> {
  const store = opts?.store ?? getQueueStore()
  const now = opts?.now ?? Date.now()
  const fetcher = opts && 'fetcher' in opts ? opts.fetcher : defaultFetcher()
  const summary: ReplaySummary = { synced: 0, definitiveFailures: 0, kept: 0, abandoned: 0 }

  const all = await store.getAll()
  const sorted = [...all].sort((a, b) => a.createdAt - b.createdAt)

  for (const m of sorted) {
    if (m.nextRetryAt && m.nextRetryAt > now) {
      summary.kept++
      continue
    }
    if (!fetcher) {
      summary.kept++
      continue
    }
    try {
      const res = await fetcher(m.url, {
        method: m.method,
        headers: { 'Content-Type': 'application/json', 'X-HPP-Offline-Replay': '1' },
        body: m.body === undefined ? undefined : JSON.stringify(m.body),
      })
      if (res.ok) {
        await store.delete(m.id)
        summary.synced++
        continue
      }
      if (res.status === 409) {
        // Conflit : last-write-wins (serveur gagne) + journalisation serveur
        await logConflict(m, 'conflict_409', res.status, fetcher)
        await store.delete(m.id)
        summary.definitiveFailures++
        continue
      }
      if (res.status === 429 || res.status >= 500) {
        const outcome = await keepWithBackoff(store, m, opts?.silent, now)
        if (outcome === 'abandoned') summary.abandoned++
        else summary.kept++
        continue
      }
      // 4xx définitif (400/401/403/404/413…) → abandon de la mutation
      const reason = await res.json().catch(() => ({}))
      await logConflict(m, `definitive_${res.status}`, res.status, fetcher)
      await store.delete(m.id)
      summary.definitiveFailures++
      if (!opts?.silent) toast.error(`Échec définitif : ${(reason as { message?: string }).message ?? `erreur ${res.status}`}`)
    } catch {
      // réseau indisponible / fetch levé → backoff
      const outcome = await keepWithBackoff(store, m, opts?.silent, now)
      if (outcome === 'abandoned') summary.abandoned++
      else summary.kept++
    }
  }

  if (!opts?.silent && (summary.synced > 0 || summary.abandoned > 0)) {
    if (summary.synced > 0) toast.success(`Synchronisé (${summary.synced})`, { description: `${summary.synced} action(s) envoyée(s) au serveur.` })
    if (summary.abandoned > 0) toast.error(`${summary.abandoned} action(s) abandonnée(s) après plusieurs échecs`)
  }
  notifyQueueListeners(summary)
  return summary
}

async function keepWithBackoff(store: QueueStore, m: QueuedMutation, silent?: boolean, now = Date.now()): Promise<'kept' | 'abandoned'> {
  const retryCount = m.retryCount + 1
  if (retryCount > MAX_RETRIES) {
    await store.delete(m.id)
    if (!silent) toast.error('Mutation abandonnée', { description: 'Action annulée après 5 tentatives échouées.' })
    return 'abandoned'
  }
  const backoff = BACKOFF_SECONDS[Math.min(retryCount - 1, BACKOFF_SECONDS.length - 1)]
  await store.put({ ...m, retryCount, nextRetryAt: now + backoff * 1000 })
  return 'kept'
}

async function logConflict(m: QueuedMutation, reason: string, status?: number, fetcher?: typeof fetch): Promise<void> {
  // AuditLog serveur (best effort — jamais bloquant)
  const doFetch = fetcher ?? (typeof fetch === 'function' ? fetch : null)
  if (!doFetch) return
  try {
    await doFetch('/api/offline/conflicts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mutationType: m.type, url: m.url, reason, status, createdAt: m.createdAt, retries: m.retryCount }),
    })
  } catch {
    // hors ligne — le log restera perdu (acceptable, best effort)
  }
}

// ---------- Listeners UI (badge ⏳ / toasts / refresh pages) ----------

type QueueListener = (summary?: ReplaySummary) => void
const listeners = new Set<QueueListener>()

export function onQueueChange(l: QueueListener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

function notifyQueueListeners(summary?: ReplaySummary) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('hpp-offline-synced', { detail: summary }))
  for (const l of listeners) {
    try {
      l(summary)
    } catch {
      // listener défaillant — ignoré
    }
  }
}

/** Compteur d'actions en attente (badge UI). */
export async function pendingMutationsCount(): Promise<number> {
  return (await getQueueStore().getAll()).length
}

/** Init : replay au boot si en ligne + à chaque retour réseau. À appeler 1× (layout). */
export function initOfflineQueue(): void {
  if (typeof window === 'undefined') return
  if (navigator.onLine) {
    setTimeout(() => void replayQueue().catch(() => undefined), 2000)
  }
  window.addEventListener('online', () => {
    void replayQueue().catch(() => undefined)
  })
}
