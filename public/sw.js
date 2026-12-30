/* HPP Platform — Service Worker Phase 6.5 (D16/D19 + D18 push) — v3 (8J-sécurité).
 * Précache l'app shell public ; runtime cache UNIQUEMENT pour les assets statiques
 * (stale-while-revalidate) et les GET JSON du portail client (network-first, mode hors-ligne D19).
 *
 * Règle sécurité (v3) : AUCUN HTML/RSC de page n'est mis en cache — en particulier
 * /gestion/* et /portail/* — une page rendue pour une session ne doit jamais pouvoir être
 * resservie par le cache après déconnexion. Déconnexion → purge immédiate de tous les caches.
 * Phase 6.5 : handlers `push` + `notificationclick` (Web Push VAPID, clic → focus/open URL).
 */
const VERSION = 'hpp-sw-v3'
const SHELL = ['/', '/offline', '/manifest.webmanifest', '/hpp-icon-192.png', '/hpp-icon-512.png']

/** Pages privées et API staff : jamais de cache (ni HTML, ni RSC, ni JSON). */
function isPrivatePath(pathname) {
  return (
    pathname.startsWith('/gestion') ||
    pathname.startsWith('/portail') ||
    pathname.startsWith('/api/gestion')
  )
}

/** Assets statiques mêmes origine (chunks Next, images, polices, manifest). */
function isStaticAsset(pathname) {
  if (pathname.startsWith('/_next/static/')) return true
  return /\.(?:png|jpe?g|gif|webp|svg|ico|woff2?|ttf|webmanifest)$/.test(pathname)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((c) => c.addAll(SHELL).catch(() => undefined)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Déconnexion (GET ou POST) → purge immédiate de TOUS les caches : aucune donnée de la
  // session (pages, JSON) ne survit à une déconnexion sur un appareil partagé.
  if (/^\/api\/auth\/(?:gestion|portail)\/logout/.test(url.pathname)) {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))))
    return
  }

  if (request.method !== 'GET') return

  // Pages (navigations HTML, requêtes RSC) et zones privées / API staff : JAMAIS de cache.
  // Le service worker laisse la requête aller au réseau → le serveur applique 307/401/403.
  if (request.mode === 'navigate' || isPrivatePath(url.pathname)) return

  // API portail client : network-first, cache des GET JSON uniquement (mode hors-ligne D19).
  // 401/403/5xx et réponses non-JSON ne sont jamais mises en cache.
  if (url.pathname.startsWith('/api/')) {
    if (!url.pathname.startsWith('/api/portail/')) return
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok && request.headers.get('accept')?.includes('application/json')) {
            const copy = res.clone()
            caches.open(VERSION).then((c) => c.put(request, copy))
          }
          return res
        })
        .catch(() => caches.match(request).then((hit) => hit ?? new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))),
    )
    return
  }

  // Assets statiques uniquement : stale-while-revalidate (jamais de HTML).
  if (!isStaticAsset(url.pathname)) return
  event.respondWith(
    caches.match(request).then((hit) => {
      const fetching = fetch(request)
        .then((res) => {
          if (res.ok && res.type !== 'opaqueredirect') {
            const copy = res.clone()
            caches.open(VERSION).then((c) => c.put(request, copy))
          }
          return res
        })
        .catch(() => hit)
      return hit ?? fetching
    }),
  )
})

// ---------- Phase 6.5 : Web Push (D18) ----------

self.addEventListener('push', (event) => {
  let payload = { title: 'HPP', body: 'Nouvelle notification', url: '/portail/home' }
  try {
    if (event.data) {
      const parsed = event.data.json()
      payload = { ...payload, ...parsed }
    }
  } catch {
    // payload texte brut — fallback défaut
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || '/hpp-icon-192.png',
      badge: '/hpp-icon-192.png',
      tag: payload.tag || undefined,
      data: { url: payload.url },
      // Android : vibre ; ne remplace que les notifs de même tag
      vibrate: [100, 50, 100],
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = (event.notification.data && event.notification.data.url) || '/portail/home'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // Focus une fenêtre existante du même path si possible
      for (const client of clientList) {
        const url = new URL(client.url)
        if (url.pathname === target && 'focus' in client) return client.focus()
      }
      // Sinon : focus n'importe quelle fenêtre de l'app et navigue
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus()
          if ('navigate' in client) return client.navigate(target)
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target)
      return undefined
    }),
  )
})
