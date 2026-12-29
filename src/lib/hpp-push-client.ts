'use client'

/**
 * Client Web Push (Phase 6.5, D18) — subscribe/unsubscribe + état permission.
 * La clé publique VAPID est récupérée côté serveur authentifié (GET /vapid-public) —
 * jamais en dur dans le bundle.
 */

export function pushSupported(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    )
  } catch {
    return false
  }
}

export function pushPermission(): NotificationPermission | 'unsupported' {
  if (!pushSupported()) return 'unsupported'
  return Notification.permission
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(base64)
  const output = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i)
  return output
}

export interface SubscribeResult {
  ok: boolean
  error?: string
}

/** Demande la permission puis souscrit + enregistre côté serveur. */
export async function subscribePush(): Promise<SubscribeResult> {
  if (!pushSupported()) return { ok: false, error: 'Notifications non supportées sur cet appareil' }
  try {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return { ok: false, error: 'Permission refusée — vous pouvez l\u2019activer plus tard dans les réglages.' }

    const reg = await navigator.serviceWorker.ready
    const vapidRes = await fetch('/api/portail/notifications/vapid-public')
    if (!vapidRes.ok) return { ok: false, error: 'Clé VAPID indisponible' }
    const { publicKey } = (await vapidRes.json()) as { publicKey: string }

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    })
    const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return { ok: false, error: 'Subscription incomplète' }
    }
    const res = await fetch('/api/portail/notifications/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } }),
    })
    if (!res.ok) return { ok: false, error: 'Enregistrement serveur impossible' }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: (e as Error).message ?? 'Erreur lors de l\u2019activation' }
  }
}

/** Désactive les push de cet appareil (navigateur + serveur). */
export async function unsubscribePush(): Promise<boolean> {
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (!sub) return true
    await fetch('/api/portail/notifications/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    })
    await sub.unsubscribe()
    return true
  } catch {
    return false
  }
}
