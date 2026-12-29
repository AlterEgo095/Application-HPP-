/**
 * Service expéditions (Phase 4 §2.1-2.2) — création numérotée EXP-YYYY-NNNN,
 * trackingId scan, machine à états COLLECTED → IN_TRANSIT → CUSTOMS → DELIVERED
 * (+ CANCELLED), events timeline, export CSV.
 *
 * Sécurité : la création/transition est réservée staff (withGestion) ; le portail
 * lit uniquement (withClientScope + events isPublic).
 */
import { Prisma } from '@prisma/client'
import { randomBytes } from 'crypto'
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { nextSequenceInTx, formatNumber } from '@/lib/hpp-sequence'
import { writeAuditLog } from '@/lib/hpp-audit'
import { notifySafe } from '@/lib/hpp-notify'

/**
 * Notification client sur transition (Phase 6.5, D18) — fire-and-forget via notifySafe
 * (qui déclenche aussi la push Web Push). JAMAIS dans une transaction, jamais bloquant.
 */
function notifyShipmentStatusSafe(s: { id: string; number: string; clientId: string; destination: string }, to: string, note?: string | null) {
  void (async () => {
    const labels: Record<string, { title: string; body: string }> = {
      IN_TRANSIT: { title: `Colis ${s.number} en transit`, body: `Votre colis ${s.number} est en route vers ${s.destination}.` },
      CUSTOMS: { title: `Colis ${s.number} arrivé en douane`, body: `Votre colis ${s.number} est en cours de dédouanement.` },
      DELIVERED: { title: `Colis ${s.number} livré ✅`, body: `Votre colis ${s.number} a été livré à ${s.destination}.` },
      CANCELLED: { title: `Colis ${s.number} annulé`, body: note ? `Motif : ${note.slice(0, 100)}` : 'Contactez votre interlocuteur HPP.' },
    }
    const n = labels[to]
    if (!n) return
    await notifySafe({
      type: 'SHIPMENT_STATUS',
      title: n.title,
      body: n.body,
      clientId: s.clientId,
      meta: { shipmentId: s.id, from: undefined, to },
    })
  })().catch((err) => console.error('[shipment] notification ignorée', err))
}

// ---------- Machine à états (Phase 4 §2.2) ----------
// COLLECTED → IN_TRANSIT | CANCELLED
// IN_TRANSIT → CUSTOMS | DELIVERED | CANCELLED
// CUSTOMS → DELIVERED | IN_TRANSIT (retour en arrière autorisé : douane → transit)
// DELIVERED : terminal · CANCELLED : terminal
export const SHIPMENT_TRANSITIONS: Record<string, string[]> = {
  COLLECTED: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['CUSTOMS', 'DELIVERED', 'CANCELLED'],
  CUSTOMS: ['DELIVERED', 'IN_TRANSIT'],
  DELIVERED: [],
  CANCELLED: [],
}

export const SHIPMENT_STATUSES = ['COLLECTED', 'IN_TRANSIT', 'CUSTOMS', 'DELIVERED', 'CANCELLED'] as const
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number]

export function assertShipmentTransition(from: string, to: string): void {
  if (!(SHIPMENT_TRANSITIONS[from] ?? []).includes(to)) {
    throw new HttpError(400, 'INVALID_TRANSITION', `Transition d'expédition impossible : ${from} → ${to}`)
  }
}

// ---------- TrackingId ----------
/** TRK-XXXXXXXX (16 hex) — unique en DB (contrainte unique + retry). */
export function generateTrackingId(): string {
  return `TRK-${randomBytes(8).toString('hex').toUpperCase()}`
}

async function uniqueTrackingId(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateTrackingId()
    const exists = await db.shipment.findUnique({ where: { trackingId: candidate }, select: { id: true } })
    if (!exists) return candidate
  }
  throw new HttpError(500, 'TRACKING_GEN_FAILED', 'Génération du code tracking impossible')
}

// ---------- Création ----------
export interface CreateShipmentInput {
  clientId: string
  origin: string
  destination: string
  mode?: string // AIR | SEA | ROAD | EXPRESS
  carrier?: string | null
  trackingNumber?: string | null
  weight?: number | null
  dimensions?: string | null
  description?: string | null
  notes?: string | null
  orderId?: string | null
}

const MODES = ['AIR', 'SEA', 'ROAD', 'EXPRESS'] as const

/** Création numérotée transactionnelle : séquence EXP + trackingId + event initial COLLECTED. */
export async function createShipment(input: CreateShipmentInput, actorId: string) {
  if (input.mode && !(MODES as readonly string[]).includes(input.mode)) {
    throw new HttpError(400, 'INVALID_MODE', `Mode invalide : ${input.mode}`)
  }
  if (!input.origin?.trim() || !input.destination?.trim()) {
    throw new HttpError(400, 'VALIDATION', 'Origine et destination sont requises')
  }
  const client = await db.client.findUnique({ where: { id: input.clientId }, select: { id: true } })
  if (!client) throw new HttpError(404, 'CLIENT_NOT_FOUND', 'Client introuvable')

  const trackingId = await uniqueTrackingId()
  const created = await db.$transaction(async (tx) => {
    const { seq, year } = await nextSequenceInTx(tx, 'EXP')
    const number = formatNumber('EXP', year, seq)
    const shipment = await tx.shipment.create({
      data: {
        number,
        trackingId,
        clientId: input.clientId,
        orderId: input.orderId ?? null,
        origin: input.origin.trim(),
        destination: input.destination.trim(),
        mode: input.mode ?? 'AIR',
        carrier: input.carrier ?? null,
        trackingNumber: input.trackingNumber ?? null,
        weight: input.weight ?? null,
        dimensions: input.dimensions ?? null,
        description: input.description ?? null,
        notes: input.notes ?? null,
        status: 'COLLECTED',
        createdBy: actorId,
      },
    })
    await tx.shipmentEvent.create({
      data: {
        shipmentId: shipment.id,
        status: 'COLLECTED',
        note: 'Colis enregistré',
        location: input.origin.trim(),
        actorId,
        isPublic: true,
      },
    })
    return shipment
  })

  await writeAuditLog({
    actorId,
    action: 'CREATE',
    entity: 'Shipment',
    entityId: created.id,
    meta: { number: created.number, trackingId, clientId: input.clientId },
  })
  return created
}

// ---------- Transition ----------
export interface TransitionInput {
  to: ShipmentStatus
  note?: string
  location?: string
  isPublic?: boolean
}

/** Transition machine à états + event horodaté + dates de borne (collected/delivered/cancelled). */
export async function transitionShipment(shipmentId: string, input: TransitionInput, actorId: string, actorRole: string) {
  const shipment = await db.shipment.findUnique({ where: { id: shipmentId } })
  if (!shipment) throw new HttpError(404, 'NOT_FOUND', 'Expédition introuvable')
  assertShipmentTransition(shipment.status, input.to)

  if (input.to === 'CANCELLED' && !input.note) {
    throw new HttpError(400, 'CANCEL_REASON_REQUIRED', 'Une raison est obligatoire pour annuler une expédition')
  }

  const now = new Date()
  const updated = await db.$transaction(async (tx) => {
    const data: Prisma.ShipmentUpdateInput = { status: input.to }
    if (input.to === 'IN_TRANSIT' && !shipment.collectedAt) data.collectedAt = now
    if (input.to === 'DELIVERED') {
      data.deliveredAt = now
      if (!shipment.collectedAt) data.collectedAt = now
    }
    if (input.to === 'CANCELLED') {
      data.cancelledAt = now
      data.cancelledBy = actorId
      data.cancelReason = input.note
    }
    const s = await tx.shipment.update({ where: { id: shipmentId }, data })
    await tx.shipmentEvent.create({
      data: {
        shipmentId,
        status: input.to,
        note: input.note,
        location: input.location,
        actorId,
        isPublic: input.isPublic ?? true,
      },
    })
    return s
  })

  await writeAuditLog({
    actorId,
    actorRole,
    action: 'STATUS',
    entity: 'Shipment',
    entityId: shipmentId,
    meta: { from: shipment.status, to: input.to, number: shipment.number },
  })

  // Phase 6.5 (D18) : push client hors transaction (IN_TRANSIT / CUSTOMS / DELIVERED / CANCELLED)
  notifyShipmentStatusSafe(updated, input.to, input.note)
  return updated
}

/** Event libre (note interne ou publique). */
export async function addShipmentEvent(
  shipmentId: string,
  data: { status?: string; note?: string; location?: string | null; isPublic?: boolean },
  actorId: string,
) {
  const shipment = await db.shipment.findUnique({ where: { id: shipmentId }, select: { id: true } })
  if (!shipment) throw new HttpError(404, 'NOT_FOUND', 'Expédition introuvable')
  const event = await db.shipmentEvent.create({
    data: {
      shipmentId,
      status: data.status ?? 'NOTE',
      note: data.note,
      location: data.location,
      actorId,
      isPublic: data.isPublic ?? true,
    },
  })
  await writeAuditLog({ actorId, action: 'NOTE', entity: 'Shipment', entityId: shipmentId, meta: { eventId: event.id } })
  return event
}

/** Annulation (raison obligatoire — §2.2). */
export async function cancelShipment(shipmentId: string, reason: string, actorId: string, actorRole: string) {
  return transitionShipment(shipmentId, { to: 'CANCELLED', note: reason }, actorId, actorRole)
}

// ---------- Export CSV ----------
const CSV_HEADERS = [
  'number', 'trackingId', 'client', 'origin', 'destination', 'mode', 'status',
  'carrier', 'trackingNumber', 'weight', 'createdAt',
] as const

function csvEscape(v: unknown): string {
  const s = String(v ?? '')
  return /[",\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}

/** Export CSV de la vue filtrée (même contrat que l'export clients Phase 2). */
export async function exportShipmentsCsv(where: Prisma.ShipmentWhereInput = {}): Promise<string> {
  const rows = await db.shipment.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 2000,
    include: { client: { select: { name: true } } },
  })
  const lines = [CSV_HEADERS.join(',')]
  for (const s of rows) {
    lines.push([
      s.number, s.trackingId, s.client.name, s.origin, s.destination, s.mode, s.status,
      s.carrier ?? '', s.trackingNumber ?? '', s.weight ?? '', s.createdAt.toISOString(),
    ].map(csvEscape).join(','))
  }
  return lines.join('\n') + '\n'
}
