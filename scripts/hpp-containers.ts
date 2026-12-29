/**
 * hpp-containers — Phase 8B (D-P8B-1..8) — conteneurs / dépôtage / groupages.
 *
 * Restauration 8J : implémentation complète (CRUD conteneurs, groupes 6 statuts,
 * membres, visibilité portail, notifications, audit, auto-archive 7j).
 *
 * INVARIANTS : soft-delete uniquement (archivedAt) — jamais de hard delete ;
 * transitions linéaires 8B ; 1 seul groupe NON-CLOSED par colis.
 */
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { nextSequenceInTx, formatNumber } from '@/lib/hpp-sequence'

export const CONTAINER_NUMBER_REGEX = /^[A-Z]{4}\d{7}$/
export const CONTAINER_SIZES = ['20DV', '40DV', '40HC', 'LCL'] as const
export const GROUP_TYPES = ['FCL', 'LCL', 'GROUPAGE'] as const
export const GROUP_AUTO_ARCHIVE_DAYS = 7

const CONTAINER_TRANSITIONS: Record<string, string[]> = {
  PLANNED: ['IN_TRANSIT'],
  IN_TRANSIT: ['ARRIVED'],
  ARRIVED: ['CLOSED'],
  CLOSED: [],
}

const GROUP_STATUSES = ['PLANNED', 'LOADING', 'DEPARTED', 'ARRIVED', 'UNSTUFFING', 'CLOSED'] as const
const GROUP_TRANSITIONS: Record<string, string[]> = {
  PLANNED: ['LOADING'],
  LOADING: ['DEPARTED'],
  DEPARTED: ['ARRIVED'],
  ARRIVED: ['UNSTUFFING'],
  UNSTUFFING: ['CLOSED'],
  CLOSED: [],
}

export interface AutoArchiveResult {
  archived: number
  references: string[]
}

export interface Actor {
  sub: string
  role: string
}

// ---------- Conteneurs ----------

export async function createContainer(
  input: { number: string; seal?: string; size?: string; carrier?: string; vessel?: string; originPort?: string; destPort?: string; etdAt?: string | Date; etaAt?: string | Date; notes?: string },
  actor: Actor
) {
  const number = (input.number ?? '').toUpperCase().trim()
  if (!CONTAINER_NUMBER_REGEX.test(number)) {
    throw new HttpError(400, 'CONTAINER_NUMBER_INVALID', 'Numéro conteneur invalide — attendu ISO 6346 (4 lettres + 7 chiffres)')
  }
  const size = input.size ?? '40HC'
  if (!(CONTAINER_SIZES as readonly string[]).includes(size)) {
    throw new HttpError(400, 'CONTAINER_SIZE_INVALID', `Taille invalide — autorisées : ${CONTAINER_SIZES.join(', ')}`)
  }
  const exists = await db.container.findUnique({ where: { number } })
  if (exists) throw new HttpError(409, 'CONTAINER_NUMBER_EXISTS', 'Ce numéro de conteneur existe déjà')
  const container = await db.container.create({
    data: {
      number,
      seal: input.seal,
      size,
      carrier: input.carrier,
      vessel: input.vessel,
      originPort: input.originPort,
      destPort: input.destPort,
      etdAt: input.etdAt ? new Date(input.etdAt) : null,
      etaAt: input.etaAt ? new Date(input.etaAt) : null,
      notes: input.notes,
      createdBy: actor.sub,
    },
  })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'CONTAINER_CREATED',
    entity: 'Container',
    entityId: container.id,
    meta: { number, size },
  })
  return container
}

export async function listContainers(opts: { status?: string; q?: string; includeArchived?: boolean } = {}) {
  if (opts.status && !CONTAINER_TRANSITIONS[opts.status]) {
    throw new HttpError(400, 'STATUS_INVALID', `Statut invalide — autorisés : ${Object.keys(CONTAINER_TRANSITIONS).join(', ')}`)
  }
  return db.container.findMany({
    where: {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.q ? { OR: [{ number: { contains: opts.q } }, { carrier: { contains: opts.q } }, { vessel: { contains: opts.q } }] } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
}

export async function getContainer(id: string) {
  const container = await db.container.findUnique({ where: { id }, include: { groups: { orderBy: { createdAt: 'desc' }, take: 20 } } })
  if (!container) throw new HttpError(404, 'CONTAINER_NOT_FOUND', 'Conteneur introuvable')
  return container
}

export async function updateContainer(
  id: string,
  patch: { status?: string; seal?: string; size?: string; carrier?: string; vessel?: string; originPort?: string; destPort?: string; etdAt?: string | Date; etaAt?: string | Date; notes?: string },
  actor: Actor
) {
  const container = await db.container.findUnique({ where: { id } })
  if (!container) throw new HttpError(404, 'CONTAINER_NOT_FOUND', 'Conteneur introuvable')
  const data: Record<string, unknown> = {}
  if (patch.status !== undefined) {
    const allowed = CONTAINER_TRANSITIONS[container.status] ?? []
    if (!allowed.includes(patch.status)) {
      throw new HttpError(400, 'TRANSITION_INVALID', `Transition ${container.status} → ${patch.status} interdite`)
    }
    data.status = patch.status
  }
  if (patch.size !== undefined) {
    if (!(CONTAINER_SIZES as readonly string[]).includes(patch.size)) {
      throw new HttpError(400, 'CONTAINER_SIZE_INVALID', `Taille invalide — autorisées : ${CONTAINER_SIZES.join(', ')}`)
    }
    data.size = patch.size
  }
  for (const k of ['seal', 'carrier', 'vessel', 'originPort', 'destPort', 'notes'] as const) {
    if (patch[k] !== undefined) data[k] = patch[k]
  }
  for (const k of ['etdAt', 'etaAt'] as const) {
    if (patch[k] !== undefined) data[k] = new Date(patch[k] as string | Date)
  }
  const updated = await db.container.update({ where: { id }, data })
  if (patch.status !== undefined && patch.status !== container.status) {
    await writeAuditLog({
      actorId: actor.sub,
      actorRole: actor.role,
      action: 'CONTAINER_STATUS_CHANGED',
      entity: 'Container',
      entityId: id,
      meta: { from: container.status, to: patch.status },
    })
  }
  return updated
}

// ---------- Groupes ----------

export async function createGroup(
  input: { name: string; containerId?: string; type?: string; notes?: string },
  actor: Actor
) {
  const name = (input.name ?? '').trim()
  if (name.length < 3) throw new HttpError(400, 'NAME_INVALID', 'Nom du groupage requis (≥ 3 caractères)')
  const type = input.type ?? 'GROUPAGE'
  if (!(GROUP_TYPES as readonly string[]).includes(type)) {
    throw new HttpError(400, 'GROUP_TYPE_INVALID', `Type invalide — autorisés : ${GROUP_TYPES.join(', ')}`)
  }
  let containerId: string | null = null
  if (input.containerId) {
    const container = await db.container.findUnique({ where: { id: input.containerId } })
    if (!container) throw new HttpError(404, 'CONTAINER_NOT_FOUND', 'Conteneur introuvable')
    if (container.status === 'CLOSED') throw new HttpError(409, 'CONTAINER_CLOSED', 'Impossible d\'associer un conteneur CLOSED')
    containerId = container.id
  }
  const group = await db.$transaction(async (tx) => {
    const { seq, year } = await nextSequenceInTx(tx, 'GRP')
    return tx.containerGroup.create({
      data: { reference: formatNumber('GRP', year, seq), name, type, containerId, notes: input.notes, createdBy: actor.sub },
    })
  })
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'GROUP_CREATED',
    entity: 'ContainerGroup',
    entityId: group.id,
    meta: { reference: group.reference, type },
  })
  return group
}

export async function listGroups(opts: { status?: string; includeArchived?: boolean; q?: string } = {}) {
  if (opts.status && !(GROUP_STATUSES as readonly string[]).includes(opts.status)) {
    throw new HttpError(400, 'STATUS_INVALID', `Statut invalide — autorisés : ${GROUP_STATUSES.join(', ')}`)
  }
  return db.containerGroup.findMany({
    where: {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.includeArchived ? {} : { archivedAt: null }),
      ...(opts.q ? { OR: [{ reference: { contains: opts.q } }, { name: { contains: opts.q } }] } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
}

export async function getGroup(id: string) {
  const group = await db.containerGroup.findUnique({ where: { id }, include: { members: { where: { removedAt: null } }, container: true } })
  if (!group) throw new HttpError(404, 'GROUP_NOT_FOUND', 'Groupage introuvable')
  return group
}

export async function updateGroup(
  id: string,
  patch: { status?: string; name?: string; containerId?: string; notes?: string },
  actor: Actor
) {
  const group = await db.containerGroup.findUnique({ where: { id }, include: { members: { where: { removedAt: null } } } })
  if (!group) throw new HttpError(404, 'GROUP_NOT_FOUND', 'Groupage introuvable')
  if (group.archivedAt) throw new HttpError(409, 'GROUP_ARCHIVED', 'Groupage archivé — modification interdite')
  const data: Record<string, unknown> = {}
  if (patch.name !== undefined) {
    const name = patch.name.trim()
    if (name.length < 3) throw new HttpError(400, 'NAME_INVALID', 'Nom du groupage requis (≥ 3 caractères)')
    data.name = name
  }
  if (patch.containerId !== undefined) {
    if (patch.containerId) {
      const container = await db.container.findUnique({ where: { id: patch.containerId } })
      if (!container) throw new HttpError(404, 'CONTAINER_NOT_FOUND', 'Conteneur introuvable')
      if (container.status === 'CLOSED') throw new HttpError(409, 'CONTAINER_CLOSED', 'Impossible d\'associer un conteneur CLOSED')
    }
    data.containerId = patch.containerId
  }
  if (patch.notes !== undefined) data.notes = patch.notes
  if (patch.status !== undefined) {
    const allowed = GROUP_TRANSITIONS[group.status] ?? []
    if (!allowed.includes(patch.status)) {
      throw new HttpError(400, 'TRANSITION_INVALID', `Transition ${group.status} → ${patch.status} interdite`)
    }
    data.status = patch.status
    if (patch.status === 'CLOSED') data.closedAt = new Date()
  }
  const updated = await db.containerGroup.update({ where: { id }, data })
  if (patch.status !== undefined && patch.status !== group.status) {
    await writeAuditLog({
      actorId: actor.sub,
      actorRole: actor.role,
      action: 'GROUP_STATUS_CHANGED',
      entity: 'ContainerGroup',
      entityId: id,
      meta: { from: group.status, to: patch.status, reference: group.reference },
    })
    const visibleMembers = group.members.filter((m) => m.clientVisible)
    for (const m of visibleMembers) {
      const shipment = await db.shipment.findUnique({ where: { id: m.shipmentId }, select: { clientId: true } })
      if (!shipment?.clientId) continue
      await db.notification.create({
        data: {
          clientId: shipment.clientId,
          type: patch.status === 'CLOSED' ? 'GROUP_CLOSED' : 'GROUP_STATUS_CHANGED',
          title: patch.status === 'CLOSED' ? `Groupage ${group.reference} clôturé` : `Groupage ${group.reference} — ${patch.status}`,
          body: `Le statut du groupage ${group.reference} est passé à ${patch.status}.`,
          meta: JSON.stringify({ reference: group.reference, status: patch.status }),
        },
      })
    }
  }
  return updated
}

// ---------- Membres ----------

export async function addGroupMember(
  groupId: string,
  shipmentId: string,
  opts: { clientVisible?: boolean },
  actor: Actor
) {
  const group = await db.containerGroup.findUnique({ where: { id: groupId } })
  if (!group) throw new HttpError(404, 'GROUP_NOT_FOUND', 'Groupage introuvable')
  if (group.archivedAt) throw new HttpError(409, 'GROUP_ARCHIVED', 'Groupage archivé — modification interdite')
  if (group.status === 'CLOSED') throw new HttpError(409, 'GROUP_CLOSED', 'Groupage clôturé — ajout interdit')
  const shipment = await db.shipment.findUnique({ where: { id: shipmentId } })
  if (!shipment) throw new HttpError(404, 'SHIPMENT_NOT_FOUND', 'Colis introuvable')
  if (shipment.status === 'CANCELLED') throw new HttpError(409, 'SHIPMENT_CANCELLED', 'Colis annulé — ajout interdit')
  if (shipment.status === 'DELIVERED') throw new HttpError(409, 'SHIPMENT_DELIVERED', 'Colis livré — ajout interdit')

  // D-P8B-3 : 1 seul groupe NON-CLOSED à la fois
  const activeMember = await db.groupMember.findFirst({
    where: { shipmentId, removedAt: null, group: { status: { not: 'CLOSED' } } },
    include: { group: { select: { reference: true } } },
  })
  if (activeMember && activeMember.groupId !== groupId) {
    throw new HttpError(409, 'SHIPMENT_ALREADY_GROUPED', `Colis déjà dans le groupage actif ${activeMember.group.reference}`)
  }

  const member = await db.groupMember.upsert({
    where: { groupId_shipmentId: { groupId, shipmentId } },
    create: { groupId, shipmentId, clientVisible: opts.clientVisible ?? true, addedBy: actor.sub, removedAt: null },
    update: { removedAt: null, clientVisible: opts.clientVisible ?? true, addedBy: actor.sub },
  })
  if (!activeMember || activeMember.groupId !== groupId) {
    await writeAuditLog({
      actorId: actor.sub,
      actorRole: actor.role,
      action: 'GROUP_MEMBER_ADDED',
      entity: 'GroupMember',
      entityId: member.id,
      meta: { groupId, shipmentId, reference: group.reference },
    })
    if (opts.clientVisible ?? true) {
      await db.notification.create({
        data: {
          clientId: shipment.clientId,
          type: 'GROUP_MEMBER_ADDED',
          title: `Colis ${shipment.number} ajouté au groupage ${group.reference}`,
          body: `Votre colis a été ajouté au groupage ${group.reference}.`,
          meta: JSON.stringify({ reference: group.reference, shipment: shipment.number }),
        },
      })
    }
  }
  return member
}

export async function updateGroupMember(
  groupId: string,
  memberId: string,
  patch: { clientVisible?: boolean; remove?: boolean },
  actor: Actor
) {
  const member = await db.groupMember.findUnique({ where: { id: memberId } })
  if (!member || member.groupId !== groupId) throw new HttpError(404, 'GROUP_MEMBER_NOT_FOUND', 'Membre introuvable')
  const group = await db.containerGroup.findUnique({ where: { id: groupId } })
  if (!group) throw new HttpError(404, 'GROUP_NOT_FOUND', 'Groupage introuvable')
  if (group.archivedAt) throw new HttpError(409, 'GROUP_ARCHIVED', 'Groupage archivé — modification interdite')
  const data: Record<string, unknown> = {}
  if (patch.remove) data.removedAt = new Date()
  if (patch.clientVisible !== undefined) data.clientVisible = patch.clientVisible
  const updated = await db.groupMember.update({ where: { id: memberId }, data })
  if (patch.clientVisible !== undefined && patch.clientVisible !== member.clientVisible) {
    await writeAuditLog({
      actorId: actor.sub,
      actorRole: actor.role,
      action: 'GROUP_MEMBER_VISIBILITY_CHANGED',
      entity: 'GroupMember',
      entityId: memberId,
      meta: { groupId, from: member.clientVisible, to: patch.clientVisible },
    })
  }
  if (patch.remove) {
    await writeAuditLog({
      actorId: actor.sub,
      actorRole: actor.role,
      action: 'GROUP_MEMBER_REMOVED',
      entity: 'GroupMember',
      entityId: memberId,
      meta: { groupId, shipmentId: member.shipmentId },
    })
  }
  return updated
}

// ---------- Visibilité portail (D-P8B-4) ----------

export interface ShipmentGroupInfo {
  reference: string
  containerNumber: string | null
  containerSize: string | null
}

export async function getShipmentGroupInfo(shipmentId: string): Promise<ShipmentGroupInfo | null> {
  const member = await db.groupMember.findFirst({
    where: { shipmentId, removedAt: null },
    include: {
      group: { include: { container: { select: { number: true, size: true } } } },
    },
  })
  if (!member || !member.clientVisible) return null
  if (member.group.archivedAt) return null
  return {
    reference: member.group.reference,
    containerNumber: member.group.container?.number ?? null,
    containerSize: member.group.container?.size ?? null,
  }
}

// ---------- Auto-archive (D-P8B-5) ----------

export async function autoArchiveClosedGroups(): Promise<AutoArchiveResult> {
  const cutoff = new Date(Date.now() - GROUP_AUTO_ARCHIVE_DAYS * 24 * 3600_000)
  const stale = await db.containerGroup.findMany({
    where: { status: 'CLOSED', closedAt: { lte: cutoff }, archivedAt: null },
    select: { id: true, reference: true, createdBy: true },
  })
  if (stale.length === 0) return { archived: 0, references: [] }
  const now = new Date()
  for (const g of stale) {
    await db.containerGroup.update({ where: { id: g.id }, data: { archivedAt: now } })
    await writeAuditLog({
      actorId: g.createdBy,
      actorRole: 'SYSTEM',
      action: 'GROUP_AUTO_ARCHIVED',
      entity: 'ContainerGroup',
      entityId: g.id,
      meta: { reference: g.reference, closedAt: cutoff.toISOString() },
    })
  }
  return { archived: stale.length, references: stale.map((g) => g.reference) }
}
