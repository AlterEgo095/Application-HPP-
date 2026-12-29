/**
 * Service réclamations (Phase 5 §3.1) — création client/staff numérotée
 * REC-YYYY-NNNN, machine à états OPEN → IN_REVIEW → RESOLVED | REJECTED,
 * thread de messages rattaché, audit.
 */
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { nextSequenceInTx, formatNumber } from '@/lib/hpp-sequence'
import { writeAuditLog } from '@/lib/hpp-audit'
import { notify, notifySafe } from '@/lib/hpp-notify'

export const CLAIM_TYPES = ['DAMAGE', 'DELAY', 'LOST', 'WRONG_ITEM', 'BILLING', 'OTHER'] as const
export type ClaimType = (typeof CLAIM_TYPES)[number]

export const CLAIM_TRANSITIONS: Record<string, string[]> = {
  OPEN: ['IN_REVIEW', 'RESOLVED', 'REJECTED'],
  IN_REVIEW: ['RESOLVED', 'REJECTED', 'OPEN'],
  RESOLVED: [],
  REJECTED: [],
  CLOSED: [],
}

export function assertClaimTransition(from: string, to: string): void {
  if (!(CLAIM_TRANSITIONS[from] ?? []).includes(to)) {
    throw new HttpError(400, 'INVALID_TRANSITION', `Transition de réclamation impossible : ${from} → ${to}`)
  }
}

export interface CreateClaimInput {
  clientId: string
  subject: string
  description: string
  type?: ClaimType
  shipmentId?: string
  invoiceId?: string
  createdBy: string // userId (client ou staff)
  actorRole: string // CLIENT | STAFF
}

/** Création transactionnelle (numérotation REC + thread de messages rattaché). */
export async function createClaim(input: CreateClaimInput) {
  if (!(CLAIM_TYPES as readonly string[]).includes(input.type ?? 'OTHER')) {
    throw new HttpError(400, 'INVALID_TYPE', `Type de réclamation invalide : ${input.type}`)
  }
  if (input.shipmentId) {
    const owned = await db.shipment.findFirst({ where: { id: input.shipmentId, clientId: input.clientId }, select: { id: true } })
    if (!owned) throw new HttpError(403, 'FORBIDDEN', 'Expédition introuvable ou accès refusé')
  }
  if (input.invoiceId) {
    const owned = await db.invoice.findFirst({ where: { id: input.invoiceId, clientId: input.clientId }, select: { id: true } })
    if (!owned) throw new HttpError(403, 'FORBIDDEN', 'Facture introuvable ou accès refusé')
  }

  const claim = await db.$transaction(async (tx) => {
    const { seq, year } = await nextSequenceInTx(tx, 'REC')
    return tx.claim.create({
      data: {
        reference: formatNumber('REC', year, seq),
        clientId: input.clientId,
        shipmentId: input.shipmentId,
        invoiceId: input.invoiceId,
        type: input.type ?? 'OTHER',
        subject: input.subject,
        description: input.description,
        status: 'OPEN',
        threads: {
          create: {
            clientId: input.clientId,
            subject: `Réclamation ${input.subject}`,
            createdBy: input.createdBy,
          },
        },
      },
      include: { threads: { select: { id: true } } },
    })
  })

  await writeAuditLog({
    actorId: input.createdBy,
    actorRole: input.actorRole,
    action: 'CREATE',
    entity: 'Claim',
    entityId: claim.id,
    meta: { reference: claim.reference, type: claim.type },
  })

  // Notification à l'autre camp : client → staff ; staff → client
  if (input.actorRole === 'CLIENT') {
    await notifySafe({ type: 'CLAIM_NEW', title: `Nouvelle réclamation ${claim.reference}`, body: input.subject, clientId: undefined })
    const { notifyStaff } = await import('@/lib/hpp-notify')
    await notifyStaff({ type: 'CLAIM_NEW', title: `Nouvelle réclamation ${claim.reference}`, body: `${input.subject}`, meta: { claimId: claim.id } })
  } else {
    await notify({
      type: 'CLAIM_NEW',
      title: `Réclamation ${claim.reference} ouverte`,
      body: input.subject,
      clientId: input.clientId,
    })
  }
  return claim
}

/** Changement de statut (staff). resolve/reject exigent une résolution/motif. */
export async function transitionClaim(
  claimId: string,
  to: 'IN_REVIEW' | 'RESOLVED' | 'REJECTED' | 'OPEN' | 'CLOSED',
  opts: { resolution?: string; actorId: string; actorRole: string },
) {
  const claim = await db.claim.findUnique({ where: { id: claimId } })
  if (!claim) throw new HttpError(404, 'NOT_FOUND', 'Réclamation introuvable')
  assertClaimTransition(claim.status, to)

  if ((to === 'RESOLVED' || to === 'REJECTED') && !opts.resolution) {
    throw new HttpError(400, 'RESOLUTION_REQUIRED', 'Une résolution/motif est obligatoire pour clôturer')
  }

  const updated = await db.$transaction(async (tx) => {
    const data: Parameters<typeof tx.claim.update>[0]['data'] = { status: to }
    if (to === 'RESOLVED' || to === 'REJECTED') {
      data.resolution = opts.resolution
      data.resolvedAt = new Date()
      data.resolvedBy = opts.actorId
    }
    const c = await tx.claim.update({ where: { id: claimId }, data })
    // traçabilité dans le thread rattaché
    const thread = await tx.messageThread.findFirst({ where: { claimId }, select: { id: true } })
    if (thread && opts.resolution) {
      await tx.message.create({
        data: {
          threadId: thread.id,
          senderRole: 'STAFF',
          senderId: opts.actorId,
          body: `[Statut : ${to}] ${opts.resolution}`,
        },
      })
      await tx.messageThread.update({ where: { id: thread.id }, data: { lastMessageAt: new Date(), unreadByClient: { increment: 1 } } })
    }
    return c
  })

  await writeAuditLog({
    actorId: opts.actorId,
    actorRole: opts.actorRole,
    action: 'STATUS',
    entity: 'Claim',
    entityId: claimId,
    meta: { from: claim.status, to, reference: claim.reference },
  })
  await notify({
    type: 'CLAIM_STATUS',
    title: `Réclamation ${claim.reference} : ${to}`,
    body: opts.resolution ?? 'Statut mis à jour',
    clientId: claim.clientId,
  })
  return updated
}
