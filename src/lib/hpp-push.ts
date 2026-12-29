/**
 * Push notifications Web Push / VAPID (Phase 6.5, D18) — levier rétention #1.
 *
 * Règle ABSOLUE (interdit 2) : JAMAIS dans une transaction DB, toujours fire-and-forget
 * (`void sendPushToUser(...).catch(...)`) — l'utilisateur voit toujours la notif in-app
 * (créée dans hpp-notify.ts) même si la push échoue.
 *
 * Clés VAPID : HPP_VAPID_PUBLIC / HPP_VAPID_PRIVATE / HPP_VAPID_SUBJECT (mailto:).
 * Si les clés sont absentes (dev/tests) → no-op silencieux { sent: 0, failed: 0, expired: 0 }.
 */
import { sendNotification, setVapidDetails } from 'web-push'
import { db } from '@/lib/db'

export interface PushPayload {
  title: string
  body: string
  url?: string // route à ouvrir au clic
  icon?: string
  tag?: string // remplace une notif identique (ex : même shipment)
  data?: Record<string, unknown>
}

export interface PushSummary {
  sent: number
  failed: number
  expired: number
}

let vapidReady = false

function ensureVapid(): boolean {
  const pub = process.env.HPP_VAPID_PUBLIC
  const priv = process.env.HPP_VAPID_PRIVATE
  if (!pub || !priv) return false
  if (!vapidReady) {
    setVapidDetails(process.env.HPP_VAPID_SUBJECT ?? 'mailto:contact@hpph.net', pub, priv)
    vapidReady = true
  }
  return true
}

function isExpiredEndpoint(err: unknown): boolean {
  const e = err as { statusCode?: number; body?: string }
  return e?.statusCode === 404 || e?.statusCode === 410 // endpoint disparu / expiré → désabonnement
}

/** Envoie une push à TOUTES les subscriptions d'un user (non expirées). */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<PushSummary> {
  if (!ensureVapid()) return { sent: 0, failed: 0, expired: 0 }
  const subs = await db.pushSubscription.findMany({ where: { userId } })
  if (subs.length === 0) return { sent: 0, failed: 0, expired: 0 }
  return deliverAll(subs.map((s) => ({ id: s.id, endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } })), payload)
}

/** Envoie une push par rôle(s) staff (ADMIN / COMMERCIAL / OPERATIONS). */
export async function sendPushToRole(roles: string[], payload: PushPayload): Promise<PushSummary> {
  const users = await db.user.findMany({ where: { role: { in: roles }, isActive: true }, select: { id: true } })
  const summary: PushSummary = { sent: 0, failed: 0, expired: 0 }
  for (const u of users) {
    const r = await sendPushToUser(u.id, payload)
    summary.sent += r.sent
    summary.failed += r.failed
    summary.expired += r.expired
  }
  return summary
}

/** Envoie une push au(x) user(s) CLIENT d'un client (compteCRM). */
export async function sendPushToClient(clientId: string, payload: PushPayload): Promise<PushSummary> {
  const users = await db.user.findMany({ where: { clientId, role: 'CLIENT', isActive: true }, select: { id: true } })
  const summary: PushSummary = { sent: 0, failed: 0, expired: 0 }
  for (const u of users) {
    const r = await sendPushToUser(u.id, payload)
    summary.sent += r.sent
    summary.failed += r.failed
    summary.expired += r.expired
  }
  return summary
}

/** Variante fire-and-forget : n'interrompt JAMAIS l'appelant (hors transaction). */
export async function sendPushSafe(target: { userId?: string; clientId?: string; roles?: string[] }, payload: PushPayload): Promise<PushSummary> {
  try {
    if (target.userId) return await sendPushToUser(target.userId, payload)
    if (target.clientId) return await sendPushToClient(target.clientId, payload)
    if (target.roles?.length) return await sendPushToRole(target.roles, payload)
    return { sent: 0, failed: 0, expired: 0 }
  } catch (err) {
    console.error('[push] échec (ignoré, fire-and-forget)', err)
    return { sent: 0, failed: 0, expired: 0 }
  }
}

// ---------- Livraison ----------

interface DeliverableSub {
  id: string
  endpoint: string
  keys: { p256dh: string; auth: string }
}

async function deliverAll(subs: DeliverableSub[], payload: PushPayload): Promise<PushSummary> {
  const summary: PushSummary = { sent: 0, failed: 0, expired: 0 }
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload))
        summary.sent++
        await db.pushSubscription.update({ where: { id: sub.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined)
      } catch (err) {
        if (isExpiredEndpoint(err)) {
          // endpoint expiré → suppression (hygiène auto)
          await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => undefined)
          summary.expired++
        } else {
          console.error('[push] échec envoi (gardée en base)', err)
          summary.failed++
        }
      }
    }),
  )
  return summary
}
