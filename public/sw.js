/* HPP Platform — Service Worker Phase 6.5 (D16/D19 + D18 push).
 * Précaches l'app shell + page hors-ligne ; runtime cache GET mêmes origines
 * (network-first pour les API, stale-while-revalidate pour les assets).
 * Phase 6.5 : handlers `push` + `notificationclick` (Web Push VAPID, clic → focus/open URL).
 */
const VERSION = 'hpp-sw-v2'
const SHELL = ['/', '/offline', '/manifest.webmanifest', '/hpp-icon-192.png', '/hpp-icon-512.png']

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
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // API : network-first, pas de cache POST/401/403
  if (url.pathname.startsWith('/api/')) {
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

  // Assets : stale-while-revalidate
  event.respondWith(
    caches.match(request).then((hit) => {
      const fetching = fetch(request)
        .then((res) => {
          if (res.ok) {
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
