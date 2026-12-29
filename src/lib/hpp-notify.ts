/**
 * Notifications (D3) : in-app + file email en DB (deliveryStatus PENDING tant que
 * SMTP n'est pas configuré — envoi rétroactif en Phase 6).
 *
 * Phase 6.5 (D18) : chaque notification IN_APP déclenche AUSSI une push Web Push
 * fire-and-forget (hpp-push.ts) — jamais dans une transaction, jamais bloquant.
 * L'utilisateur voit la notif in-app même si la push échoue.
 */
import { db } from '@/lib/db'

export interface NotifyInput {
  userId?: string
  clientId?: string
  type: string
  title: string
  body: string
  meta?: Record<string, unknown>
  email?: { to: string; subject?: string } // file email optionnelle
}

/** URL de destination au clic sur la push — déduite du type + meta (côté client). */
function pushUrlFor(type: string, meta: Record<string, unknown> | undefined, audience: 'client' | 'staff'): string {
  if (meta?.url && typeof meta.url === 'string') return meta.url
  if (type === 'MESSAGE_NEW') {
    const threadId = typeof meta?.threadId === 'string' ? meta.threadId : ''
    return audience === 'staff' ? `/gestion/messages/${threadId}` : `/portail/messages/${threadId}`
  }
  if (meta?.claimId) return audience === 'staff' ? `/gestion/claims/${String(meta.claimId)}` : `/portail/claims/${String(meta.claimId)}`
  if (meta?.shipmentId) return `/portail/shipments/${String(meta.shipmentId)}`
  if (type.startsWith('QUOTE')) return audience === 'staff' ? '/gestion/quotes' : '/portail/quotes'
  if (type.startsWith('INVOICE') || type.startsWith('PAYMENT')) return audience === 'staff' ? '/gestion/invoices' : '/portail/invoices'
  if (type === 'FOLLOWUP_OVERDUE') return '/gestion/more'
  return audience === 'staff' ? '/gestion/dashboard' : '/portail/home'
}

/** Déclenche la push fire-and-forget — n'attend RIEN, ne remonte JAMAIS d'erreur. */
function firePush(input: NotifyInput, audience: 'client' | 'staff') {
  const payload = {
    title: input.title,
    body: input.body.slice(0, 140),
    url: pushUrlFor(input.type, input.meta, audience),
    tag: input.type === 'MESSAGE_NEW' && input.meta?.threadId ? `msg-${String(input.meta.threadId)}` : undefined,
  }
  void (async () => {
    const { sendPushSafe } = await import('@/lib/hpp-push')
    if (audience === 'staff' && input.userId) {
      await sendPushSafe({ userId: input.userId }, payload)
    } else if (input.userId) {
      await sendPushSafe({ userId: input.userId }, payload)
    } else if (input.clientId) {
      await sendPushSafe({ clientId: input.clientId }, payload)
    }
  })().catch((err) => console.error('[push] firePush ignoré', err))
}

export async function notify(input: NotifyInput) {
  const rows: { channel: string; deliveryStatus: string; userId?: string; clientId?: string }[] = [
    { channel: 'IN_APP', deliveryStatus: 'SENT', userId: input.userId, clientId: input.clientId },
  ]
  if (input.email) {
    rows.push({ channel: 'EMAIL', deliveryStatus: 'PENDING', userId: input.userId, clientId: input.clientId })
  }
  for (const r of rows) {
    await db.notification.create({
      data: {
        userId: r.userId,
        clientId: r.clientId,
        type: input.type,
        channel: r.channel,
        title: input.title,
        body: input.body,
        meta: input.meta ? JSON.stringify(input.meta) : undefined,
        deliveryStatus: r.deliveryStatus,
      },
    })
  }
  // Push Web Push fire-and-forget (D18) — cible : user précis OU tous les users du client
  if (input.userId) {
    const target = await db.user.findUnique({ where: { id: input.userId }, select: { role: true } })
    const audience = target && target.role !== 'CLIENT' ? 'staff' : 'client'
    firePush(input, audience)
  } else if (input.clientId) {
    firePush(input, 'client')
  }
}

/** Notification "à HPP" (staff) : queue email vers la direction + in-app ADMIN. */
export async function notifyStaff(input: { type: string; title: string; body: string; meta?: Record<string, unknown> }) {
  const admins = await db.user.findMany({ where: { role: 'ADMIN', isActive: true }, select: { id: true } })
  for (const a of admins) {
    await notify({ userId: a.id, ...input })
  }
}

/** Variante fire-and-forget sûre (hors transaction) — ne remonte jamais d'exception non gérée. */
export async function notifySafe(input: NotifyInput) {
  try {
    await notify(input)
  } catch (err) {
    console.error('[notify] échec notification (ignoré)', err)
  }
}

export async function notifyStaffSafe(input: { type: string; title: string; body: string; meta?: Record<string, unknown> }) {
  try {
    await notifyStaff(input)
  } catch (err) {
    console.error('[notify] échec notification staff (ignoré)', err)
  }
}
