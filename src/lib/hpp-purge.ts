/**
 * Phase 6 — purge automatique des données obsolètes (cron daily §4.1).
 * - Notification : lues > 730 j (2 ans), non lues > 730 j
 * - PushSubscription : inactives > 30 j (pas de renew/usage récent)
 * - RefreshToken : expirés ou révoqués > 90 j
 * Retourne les compteurs (journalisés par le cron daily).
 */
import { db } from '@/lib/db'

export async function purgeStaleData() {
  const now = new Date()
  const twoYearsAgo = new Date(now.getTime() - 730 * 86400_000)
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400_000)
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 86400_000)

  // Notifications anciennes (lues ou non) — in-app uniquement ; les files EMAIL
  // PENDING restent (traitement rétroactif SMTP).
  const notifications = await db.notification.deleteMany({
    where: { channel: 'IN_APP', createdAt: { lt: twoYearsAgo } },
  })

  // Push subscriptions inactives > 30 j — critère lastSeenAt (dernier usage réel).
  const pushSubs = await db.pushSubscription.deleteMany({
    where: { lastSeenAt: { lt: thirtyDaysAgo } },
  })

  // Refresh tokens morts : expirés OU révoqués depuis > 90 j
  const refreshTokens = await db.refreshToken.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: now } },
        { revokedAt: { lt: ninetyDaysAgo } },
      ],
    },
  })

  return {
    notifications: notifications.count,
    pushSubscriptions: pushSubs.count,
    refreshTokens: refreshTokens.count,
  }
}
