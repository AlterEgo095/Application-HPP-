/**
 * Fusion de clients (Phase 2 §3.9) — transaction atomique unique, rollback total
 * si échec (interdit 21). Toutes les relations du secondaire migrent vers le primaire,
 * tags/notes dédoublonnés, secondaire archivé, ClientMergeLog obligatoire.
 */
import { db } from '@/lib/db'

export interface MergeInput {
  primaryClientId: string
  secondaryClientId: string
  mergedBy: string
  reason: string
}

export interface MergeResult {
  mergeLogId: string
  migratedCounts: Record<string, number>
}

export class MergeError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0]

/** Compte les entités migrables d'un client (pour l'aperçu de confirmation). */
export async function countMergeableEntities(clientId: string) {
  const [quoteRequests, quotes, orders, shipments, documents, payments, claims, notes, followUps, tags, threads] =
    await Promise.all([
      db.quoteRequest.count({ where: { convertedClientId: clientId } }),
      db.quote.count({ where: { clientId } }),
      db.order.count({ where: { clientId } }),
      db.shipment.count({ where: { clientId } }),
      db.document.count({ where: { clientId } }),
      db.payment.count({ where: { clientId } }),
      db.claim.count({ where: { clientId } }),
      db.clientNote.count({ where: { clientId, archivedAt: null } }),
      db.followUp.count({ where: { clientId } }),
      db.clientTag.count({ where: { clientId } }),
      db.messageThread.count({ where: { clientId } }),
    ])
  return { quoteRequests, quotes, orders, shipments, documents, payments, claims, notes, followUps, tags, threads }
}

/**
 * Fusion atomique : secondaire → primaire.
 * - migration de toutes les FK client
 * - dédoublonnage tags (même tag) et notes (même contenu+auteur)
 * - secondaire : archivedAt + note de fusion
 * - ClientMergeLog avec counts JSON
 */
export async function mergeClients(input: MergeInput): Promise<MergeResult> {
  const { primaryClientId, secondaryClientId, mergedBy, reason } = input

  if (primaryClientId === secondaryClientId) {
    throw new MergeError('SELF_MERGE', 'Impossible de fusionner un client avec lui-même')
  }
  if (!reason || reason.trim().length < 10) {
    throw new MergeError('REASON_TOO_SHORT', 'Raison obligatoire (10 caractères minimum)')
  }

  const [primary, secondary] = await Promise.all([
    db.client.findUnique({ where: { id: primaryClientId } }),
    db.client.findUnique({ where: { id: secondaryClientId } }),
  ])
  if (!primary) throw new MergeError('PRIMARY_NOT_FOUND', 'Client primaire introuvable')
  if (!secondary) throw new MergeError('SECONDARY_NOT_FOUND', 'Client secondaire introuvable')
  if (primary.archivedAt || secondary.archivedAt) {
    throw new MergeError('ALREADY_ARCHIVED', 'Un des deux clients est déjà archivé')
  }

  return db.$transaction(async (tx: Tx) => {
    // 1. Entités métier : re-affectation directe des FK.
    const [quoteRequests, quotes, orders, shipments, documents, payments, claims, followUps, threads] =
      await Promise.all([
        tx.quoteRequest.updateMany({ where: { convertedClientId: secondaryClientId }, data: { convertedClientId: primaryClientId } }),
        tx.quote.updateMany({ where: { clientId: secondaryClientId }, data: { clientId: primaryClientId } }),
        tx.order.updateMany({ where: { clientId: secondaryClientId }, data: { clientId: primaryClientId } }),
        tx.shipment.updateMany({ where: { clientId: secondaryClientId }, data: { clientId: primaryClientId } }),
        tx.document.updateMany({ where: { clientId: secondaryClientId }, data: { clientId: primaryClientId } }),
        tx.payment.updateMany({ where: { clientId: secondaryClientId }, data: { clientId: primaryClientId } }),
        tx.claim.updateMany({ where: { clientId: secondaryClientId }, data: { clientId: primaryClientId } }),
        tx.followUp.updateMany({ where: { clientId: secondaryClientId }, data: { clientId: primaryClientId } }),
        tx.messageThread.updateMany({ where: { clientId: secondaryClientId }, data: { clientId: primaryClientId } }),
      ])

    // 2. Tags : dédoublonnage sur le même tag (unique clientId+tag).
    const secTags = await tx.clientTag.findMany({ where: { clientId: secondaryClientId } })
    let tagsDropped = 0
    for (const t of secTags) {
      const dup = await tx.clientTag.findFirst({ where: { clientId: primaryClientId, tag: t.tag } })
      if (dup) {
        await tx.clientTag.delete({ where: { id: t.id } })
        tagsDropped++
      } else {
        await tx.clientTag.update({ where: { id: t.id }, data: { clientId: primaryClientId } })
      }
    }

    // 3. Notes : migre, dédoublonne si même contenu + même auteur déjà présent.
    const secNotes = await tx.clientNote.findMany({ where: { clientId: secondaryClientId, archivedAt: null } })
    let notesDropped = 0
    for (const n of secNotes) {
      const dup = await tx.clientNote.findFirst({
        where: { clientId: primaryClientId, content: n.content, authorId: n.authorId, archivedAt: null },
      })
      if (dup) {
        await tx.clientNote.update({ where: { id: n.id }, data: { archivedAt: new Date() } })
        notesDropped++
      } else {
        await tx.clientNote.update({ where: { id: n.id }, data: { clientId: primaryClientId } })
      }
    }

    // 4. Notifications client-facing suivent le primaire.
    const notifications = await tx.notification.updateMany({ where: { clientId: secondaryClientId }, data: { clientId: primaryClientId } })

    // 5. Champ email : si le primaire n'a pas d'email, hérite celui du secondaire
    // (on libère d'abord l'email du secondaire pour éviter la contrainte unique).
    let emailMerged = false
    if (!primary.email && secondary.email) {
      await tx.client.update({ where: { id: secondaryClientId }, data: { email: null } })
      await tx.client.update({ where: { id: primaryClientId }, data: { email: secondary.email } })
      emailMerged = true
    }

    // 6. Secondaire archivé + traçabilité.
    await tx.client.update({
      where: { id: secondaryClientId },
      data: { archivedAt: new Date(), archivedBy: mergedBy },
    })
    await tx.clientNote.create({
      data: {
        clientId: primaryClientId,
        authorId: mergedBy,
        type: 'OTHER',
        content: `Fusion avec client ${secondary.name} (${secondary.id}) le ${new Date().toISOString()} — raison : ${reason.trim()}`,
      },
    })

    const migratedCounts = {
      quoteRequests: quoteRequests.count,
      quotes: quotes.count,
      orders: orders.count,
      shipments: shipments.count,
      documents: documents.count,
      payments: payments.count,
      claims: claims.count,
      followUps: followUps.count,
      threads: threads.count,
      notifications: notifications.count,
      tagsMoved: secTags.length - tagsDropped,
      tagsDropped,
      notesMoved: secNotes.length - notesDropped,
      notesDropped,
      emailMerged: emailMerged ? 1 : 0,
    }

    // 7. Journal de fusion obligatoire (interdit 21).
    const log = await tx.clientMergeLog.create({
      data: {
        primaryClientId,
        secondaryClientId,
        mergedBy,
        migratedCounts: JSON.stringify(migratedCounts),
        reason: reason.trim(),
      },
    })

    return { mergeLogId: log.id, migratedCounts }
  })
}
