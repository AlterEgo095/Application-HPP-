/**
 * 8J-sécurité — politique de cache du service worker (public/sw.js v3).
 *
 * Garanties testées :
 *  - aucune page (navigation HTML / requête RSC) n'est interceptée → jamais de HTML
 *    d'une session dans le cache du navigateur (après déconnexion, /gestion/* et /portail/*
 *    ne peuvent pas être resservis depuis le cache) ;
 *  - /gestion, /portail, /api/gestion ne sont jamais mis en cache ;
 *  - seuls les GET JSON du portail (hors-ligne D19) et les assets statiques sont cachés ;
 *  - une requête de déconnexion purge tous les caches.
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

type Handler = (event: Record<string, unknown>) => void

function loadServiceWorker() {
  const src = readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8')
  const handlers: Record<string, Handler> = {}
  const cacheStore = new Map<string, Map<string, Response>>()
  const caches = {
    open: vi.fn(async (name: string) => {
      if (!cacheStore.has(name)) cacheStore.set(name, new Map())
      const m = cacheStore.get(name)!
      return { put: vi.fn(async (req: { url: string }, res: Response) => { m.set(req.url, res) }), addAll: vi.fn(async () => undefined) }
    }),
    match: vi.fn(async (req: { url: string }) => {
      for (const m of cacheStore.values()) if (m.has(req.url)) return m.get(req.url)
      return undefined
    }),
    keys: vi.fn(async () => [...cacheStore.keys()]),
    delete: vi.fn(async (k: string) => { cacheStore.delete(k); return true }),
  }
  const fetchMock = vi.fn(async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
  const self = {
    location: { origin: 'https://hpph.net' },
    addEventListener: (name: string, fn: Handler) => { handlers[name] = fn },
    skipWaiting: () => undefined,
    clients: { claim: () => undefined, matchAll: async () => [], openWindow: async () => undefined },
    registration: { showNotification: async () => undefined },
  }
  new Function('self', 'caches', 'fetch', src)(self, caches, fetchMock)
  return { handlers, caches, cacheStore, fetchMock }
}

type Req = { method: string; url: string; mode: string; headers: { get: (k: string) => string | null } }

function req(method: string, pathname: string, opts: { mode?: string; accept?: string } = {}): Req {
  const h: Record<string, string> = {}
  if (opts.accept) h.accept = opts.accept
  return { method, url: 'https://hpph.net' + pathname, mode: opts.mode ?? 'cors', headers: { get: (k) => h[k.toLowerCase()] ?? null } }
}

function fire(handlers: Record<string, Handler>, request: Req) {
  const event = { request, respondWith: vi.fn(), waitUntil: vi.fn(), notification: { close: () => undefined, data: null } }
  handlers.fetch(event)
  return event
}

describe('sw.js v3 — politique de cache (8J-sécurité)', () => {
  const { handlers, caches, cacheStore } = loadServiceWorker()

  it('SW v3 : le précache ne contient que des pages publiques', () => {
    expect(readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8')).toContain("const VERSION = 'hpp-sw-v3'")
    const install = { waitUntil: vi.fn() }
    handlers.install(install)
    expect(caches.open).toHaveBeenCalledWith('hpp-sw-v3')
    const addAll = vi.mocked(caches.open).mock.results[0]?.value as Promise<{ addAll: ReturnType<typeof vi.fn> }>
    return addAll.then((c) => expect(c.addAll).toHaveBeenCalledWith(['/', '/offline', '/manifest.webmanifest', '/hpp-icon-192.png', '/hpp-icon-512.png']))
  })

  it('navigation HTML vers /gestion/dashboard → non interceptée (réseau = 307 serveur)', () => {
    expect(fire(handlers, req('GET', '/gestion/dashboard', { mode: 'navigate' })).respondWith).not.toHaveBeenCalled()
  })

  it('navigation HTML vers /portail/home → non interceptée', () => {
    expect(fire(handlers, req('GET', '/portail/home', { mode: 'navigate' })).respondWith).not.toHaveBeenCalled()
  })

  it('navigation HTML vers / (page d entrée) → non interceptée (jamais de HTML en cache)', () => {
    expect(fire(handlers, req('GET', '/', { mode: 'navigate' })).respondWith).not.toHaveBeenCalled()
  })

  it('requête RSC (mode cors) vers /gestion/dashboard → non interceptée', () => {
    expect(fire(handlers, req('GET', '/gestion/dashboard')).respondWith).not.toHaveBeenCalled()
  })

  it('GET /api/gestion/clients (JSON) → jamais mis en cache', () => {
    expect(fire(handlers, req('GET', '/api/gestion/clients', { accept: 'application/json' })).respondWith).not.toHaveBeenCalled()
  })

  it('asset sous /gestion (ex. /gestion/logo.png) → jamais mis en cache', () => {
    expect(fire(handlers, req('GET', '/gestion/logo.png')).respondWith).not.toHaveBeenCalled()
  })

  it('GET /api/portail/me (JSON) → network-first avec cache (mode hors-ligne)', () => {
    const e = fire(handlers, req('GET', '/api/portail/me', { accept: 'application/json' }))
    expect(e.respondWith).toHaveBeenCalledTimes(1)
  })

  it('POST /api/portail/shipments → non intercepté (jamais de cache sur les écritures)', () => {
    expect(fire(handlers, req('POST', '/api/portail/shipments', { accept: 'application/json' })).respondWith).not.toHaveBeenCalled()
  })

  it('asset statique /_next/static/chunks/app.js → stale-while-revalidate', () => {
    expect(fire(handlers, req('GET', '/_next/static/chunks/app.js')).respondWith).toHaveBeenCalledTimes(1)
  })

  it('déconnexion → purge de tous les caches (quelle que soit la méthode)', async () => {
    cacheStore.set('hpp-sw-v2', new Map())
    cacheStore.set('hpp-sw-v3', new Map([['https://hpph.net/api/portail/me', new Response('{}')]]))
    const e = fire(handlers, req('POST', '/api/auth/gestion/logout?scope=gestion&global=1'))
    expect(e.respondWith).not.toHaveBeenCalled()
    expect(e.waitUntil).toHaveBeenCalledTimes(1)
    await e.waitUntil.mock.calls[0][0]
    expect(cacheStore.size).toBe(0)
  })

  it('déconnexion portail → purge également', async () => {
    cacheStore.set('hpp-sw-v3', new Map())
    const e = fire(handlers, req('POST', '/api/auth/portail/logout'))
    await e.waitUntil.mock.calls[0][0]
    expect(cacheStore.size).toBe(0)
  })
})
