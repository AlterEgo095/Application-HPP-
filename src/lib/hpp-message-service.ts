/**
 * Service messages (Phase 5 §3.1) — threads client↔staff, unread counters,
 * SSE-friendly (polling par lastMessageId côté stream).
 * Isolation : TOUTES les lectures/écritures sont filtrées par clientId de session.
 */
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { notifySafe } from '@/lib/hpp-notify'
import { writeAuditLog } from '@/lib/hpp-audit'

export interface ThreadRow {
  id: string
  subject: string | null
  claimId: string | null
  lastMessageAt: Date
  unreadByClient: number
  unreadByStaff: number
  archived: boolean
  messages: { body: string; senderRole: string; createdAt: Date }[]
}

/** Threads d'un client (portail) — dernier message inclus pour l'aperçu. */
export async function listThreadsForClient(clientId: string, opts?: { archived?: boolean }) {
  const threads = await db.messageThread.findMany({
    where: { clientId, archived: opts?.archived ?? false },
    orderBy: { lastMessageAt: 'desc' },
    take: 50,
    include: { messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { body: true, senderRole: true, createdAt: true } } },
  })
  return threads
}

/** Tous les threads (staff) — filtre client optionnel. */
export async function listThreadsForStaff(clientId?: string) {
  return db.messageThread.findMany({
    where: { archived: false, ...(clientId ? { clientId } : {}) },
    orderBy: { lastMessageAt: 'desc' },
    take: 100,
    include: {
      client: { select: { id: true, name: true } },
      messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { body: true, senderRole: true, createdAt: true } },
    },
  })
}

/** Accès thread : portail = ownership strict, staff = autorisé. → null si interdit. */
export async function getThreadForAccess(threadId: string, clientId?: string) {
  return db.messageThread.findFirst({
    where: { id: threadId, ...(clientId ? { clientId } : {}) },
    include: { client: { select: { id: true, name: true } } },
  })
}

export async function getMessages(threadId: string, afterId?: string) {
  return db.message.findMany({
    where: { threadId, ...(afterId ? { id: { gt: afterId } } : {}) },
    orderBy: { createdAt: 'asc' },
    take: 200,
    select: {
      id: true, senderRole: true, senderId: true, body: true, readAt: true, createdAt: true,
      attachments: { select: { id: true, title: true, mimeType: true, sizeBytes: true } }, // Phase 6.5
    },
  })
}

/** Nouveau message — met à jour thread + unread du camp opposé + notification.
 * Phase 6.5 : pièces jointes pré-uploadées (Documents MESSAGE_ATTACHMENT du même client).
 * Validation isolation : tout doc hors périmètre → 403 ; > 5 PJ → 400 ; > 25 Mo au total → 413. */
export const MAX_ATTACHMENTS_PER_MESSAGE = 5
export const MAX_ATTACHMENTS_TOTAL_BYTES = 25 * 1024 * 1024

export async function postMessage(
  threadId: string,
  sender: { id: string; role: string }, // role: CLIENT | ADMIN/COMMERCIAL/OPERATIONS
  body: string,
  attachmentIds?: string[],
) {
  const thread = await db.messageThread.findUnique({ where: { id: threadId } })
  if (!thread) throw new HttpError(404, 'NOT_FOUND', 'Conversation introuvable')

  const isClient = sender.role === 'CLIENT'
  if (isClient && thread.clientId !== (await db.user.findUnique({ where: { id: sender.id }, select: { clientId: true } }))?.clientId) {
    throw new HttpError(403, 'FORBIDDEN', 'Conversation hors périmètre')
  }

  // ---------- Pièces jointes (Phase 6.5) ----------
  let linkedDocs: { id: string; uuid: string; title: string | null; mimeType: string; sizeBytes: number; path: string }[] = []
  if (attachmentIds?.length) {
    if (attachmentIds.length > MAX_ATTACHMENTS_PER_MESSAGE) {
      throw new HttpError(400, 'TOO_MANY_ATTACHMENTS', `Maximum ${MAX_ATTACHMENTS_PER_MESSAGE} pièces jointes par message`)
    }
    const docs = await db.document.findMany({
      where: { id: { in: attachmentIds }, archivedAt: null, docType: 'MESSAGE_ATTACHMENT' },
      select: { id: true, uuid: true, clientId: true, title: true, mimeType: true, sizeBytes: true, path: true, messageId: true },
    })
    // Isolation stricte : chaque doc doit appartenir au client du thread + ne pas être déjà rattaché
    for (const d of docs) {
      if (d.clientId !== thread.clientId) {
        throw new HttpError(403, 'FORBIDDEN', 'Pièce jointe hors périmètre')
      }
      if (d.messageId) {
        throw new HttpError(400, 'ATTACHMENT_ALREADY_SENT', 'Pièce jointe déjà envoyée dans un message')
      }
    }
    if (docs.length !== new Set(attachmentIds).size) {
      throw new HttpError(404, 'ATTACHMENT_NOT_FOUND', 'Pièce jointe introuvable ou déjà utilisée')
    }
    const total = docs.reduce((acc, d) => acc + d.sizeBytes, 0)
    if (total > MAX_ATTACHMENTS_TOTAL_BYTES) {
      throw new HttpError(413, 'ATTACHMENTS_TOO_LARGE', `Taille totale des pièces jointes > 25 Mo (${Math.round(total / 1024 / 1024)} Mo)`)
    }
    linkedDocs = docs.map((d) => ({ id: d.id, uuid: d.uuid, title: d.title, mimeType: d.mimeType, sizeBytes: d.sizeBytes, path: d.path }))
  }

  const message = await db.$transaction(async (tx) => {
    const msg = await tx.message.create({
      data: { threadId, senderRole: isClient ? 'CLIENT' : 'STAFF', senderId: sender.id, body: body.slice(0, 2000) },
    })
    if (linkedDocs.length) {
      // liaison M2M via Document.messageId — ownership déjà vérifié ci-dessus
      await tx.document.updateMany({
        where: { id: { in: linkedDocs.map((d) => d.id) } },
        data: { messageId: msg.id },
      })
    }
    await tx.messageThread.update({
      where: { id: threadId },
      data: {
        lastMessageAt: new Date(),
        ...(isClient ? { unreadByStaff: { increment: 1 } } : { unreadByClient: { increment: 1 } }),
      },
    })
    // le camp qui envoie a lu ce qu'il y avait
    await tx.message.updateMany({
      where: { threadId, senderRole: isClient ? 'STAFF' : 'CLIENT', readAt: null },
      data: { readAt: new Date() },
    })
    await tx.messageThread.update({
      where: { id: threadId },
      data: isClient ? { unreadByClient: 0 } : { unreadByStaff: 0 },
    })
    return msg
  })

  await writeAuditLog({
    actorId: sender.id,
    actorRole: sender.role,
    action: 'MESSAGE_SEND',
    entity: 'MessageThread',
    entityId: threadId,
    meta: { messageId: message.id, asClient: isClient },
  })

  // Notification au camp opposé (fire-and-forget)
  if (isClient) {
    const { notifyStaff } = await import('@/lib/hpp-notify')
    await notifyStaff({ type: 'MESSAGE_NEW', title: 'Nouveau message client', body: body.slice(0, 80), meta: { threadId } })
  } else {
    await notifySafe({ type: 'MESSAGE_NEW', title: 'Nouveau message de HPP', body: body.slice(0, 80), clientId: thread.clientId })
  }
  return message
}

/** Marquer les messages du camp opposé comme lus. */
export async function markThreadRead(threadId: string, asClient: boolean, userId: string) {
  await db.message.updateMany({
    where: { threadId, senderRole: asClient ? 'STAFF' : 'CLIENT', readAt: null },
    data: { readAt: new Date() },
  })
  await db.messageThread.update({
    where: { id: threadId },
    data: asClient ? { unreadByClient: 0 } : { unreadByStaff: 0 },
  })
}
