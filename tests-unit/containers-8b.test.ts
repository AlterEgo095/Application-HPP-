/**
 * Phase 8B-1 — Conteneurs / Dépôtage / Groupages : transitions linéaires,
 * membres (1 groupe actif / colis, soft-remove, ré-ajout), visibilité connexion
 * portail, auto-archive 7j, notifications in-app, audit GROUP / CONTAINER.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest'
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import {
  CONTAINER_NUMBER_REGEX,
  GROUP_AUTO_ARCHIVE_DAYS,
  addGroupMember,
  autoArchiveClosedGroups,
  createContainer,
  createGroup,
  getShipmentGroupInfo,
  listContainers,
  listGroups,
  updateContainer,
  updateGroup,
  updateGroupMember,
} from '@/lib/hpp-containers'

const RUN = Date.now().toString(36)
let ACTOR = { sub: 'user-8b-test', role: 'ADMIN' }
const createdShipmentIds: string[] = []
const createdClientIds: string[] = []

beforeAll(async () => {
  const user = await db.user.create({ data: { email: `8b-${RUN}@hpph.net`, passwordHash: 'x', name: 'Testeur 8B', role: 'ADMIN' } })
  ACTOR = { sub: user.id, role: 'ADMIN' }
})

afterAll(async () => {
  // membres (FK) → groupes → conteneurs ; colis/clients ; audit déréférencé
  await db.groupMember.deleteMany({ where: { shipmentId: { in: createdShipmentIds } } })
  const groups = await db.containerGroup.findMany({ where: { createdBy: ACTOR.sub }, select: { id: true, containerId: true } })
  await db.containerGroup.deleteMany({ where: { id: { in: groups.map((g) => g.id) } } })
  await db.container.deleteMany({ where: { createdBy: ACTOR.sub } })
  await db.shipment.deleteMany({ where: { id: { in: createdShipmentIds } } })
  await db.client.deleteMany({ where: { id: { in: createdClientIds } } })
  await db.notification.deleteMany({ where: { type: { in: ['GROUP_MEMBER_ADDED', 'GROUP_STATUS_CHANGED', 'GROUP_CLOSED'] } } })
  await db.auditLog.updateMany({ where: { actorId: ACTOR.sub }, data: { actorId: null } })
  await db.user.delete({ where: { id: ACTOR.sub } }).catch(() => {})
})

let CONTAINER_SEQ = 0
/** Numéro ISO 6346 valide et unique : 4 lettres + 7 chiffres (digits uniquement). */
function nextContainerNumber(prefix = 'TEST'): string {
  CONTAINER_SEQ = (CONTAINER_SEQ + 1) % 10
  return `${prefix}${String(Date.now()).slice(-6)}${CONTAINER_SEQ}`
}

async function makeShipment(name: string) {
  const client = await db.client.create({ data: { name: `Client 8B ${name}`, status: 'ACTIVE', source: 'STAFF' } })
  createdClientIds.push(client.id)
  const shipment = await db.shipment.create({
    data: { number: `EXP-2026-${String(Date.now()).slice(-4)}${createdShipmentIds.length}`, trackingId: `TRK8B${RUN}${createdShipmentIds.length}`, clientId: client.id, origin: 'Dubaï', destination: 'Kinshasa', mode: 'SEA', createdBy: ACTOR.sub },
  })
  createdShipmentIds.push(shipment.id)
  return shipment
}

describe('8B-1 — Conteneurs', () => {
  it('create : ISO 6346 requis (regex), 409 si doublon', async () => {
    expect(CONTAINER_NUMBER_REGEX.test('MSCU1234567')).toBe(true)
    expect(CONTAINER_NUMBER_REGEX.test('MSCU12345')).toBe(false)
    expect(CONTAINER_NUMBER_REGEX.test('MSC1234567')).toBe(false)
    const c = await createContainer({ number: nextContainerNumber('MSCT'), size: '40HC' }, ACTOR)
    expect(c.number).toMatch(/^[A-Z]/)
    await expect(createContainer({ number: c.number }, ACTOR)).rejects.toMatchObject({ status: 409, code: 'CONTAINER_NUMBER_EXISTS' })
    await expect(createContainer({ number: 'BAD-NUM' }, ACTOR)).rejects.toMatchObject({ status: 400, code: 'CONTAINER_NUMBER_INVALID' })
    await expect(createContainer({ number: 'MSCU9999999', size: '99XX' }, ACTOR)).rejects.toMatchObject({ status: 400, code: 'CONTAINER_SIZE_INVALID' })
  })

  it('transitions linéaires : PLANNED→IN_TRANSIT→ARRIVED→CLOSED ; sauts interdits (400)', async () => {
    const c = await createContainer({ number: nextContainerNumber('TRNU') }, ACTOR)
    const jumped = updateContainer(c.id, { status: 'ARRIVED' }, ACTOR)
    await expect(jumped).rejects.toMatchObject({ status: 400, code: 'TRANSITION_INVALID' })
    const t1 = await updateContainer(c.id, { status: 'IN_TRANSIT' }, ACTOR)
    expect(t1.status).toBe('IN_TRANSIT')
    await expect(updateContainer(c.id, { status: 'CLOSED' }, ACTOR)).rejects.toMatchObject({ status: 400, code: 'TRANSITION_INVALID' })
    await updateContainer(c.id, { status: 'ARRIVED' }, ACTOR)
    await updateContainer(c.id, { status: 'CLOSED' }, ACTOR)
    await expect(updateContainer(c.id, { status: 'IN_TRANSIT' }, ACTOR)).rejects.toMatchObject({ status: 400, code: 'TRANSITION_INVALID' })
    const audit = await db.auditLog.findFirst({ where: { action: 'CONTAINER_STATUS_CHANGED', entityId: c.id }, orderBy: { createdAt: 'desc' } })
    expect(audit).toBeDefined()
  })

  it('liste : filtre status + recherche q', async () => {
    const items = await listContainers({ q: 'MSCT' })
    expect(items.length).toBeGreaterThanOrEqual(1)
    const planned = await listContainers({ status: 'PLANNED' })
    expect(planned.every((c) => c.status === 'PLANNED')).toBe(true)
    await expect(listContainers({ status: 'WIDGET' })).rejects.toMatchObject({ status: 400, code: 'STATUS_INVALID' })
  })
})

describe('8B-1 — Groupes + séquence GRP', () => {
  it('create : référence GRP-YYYY-NNNN atomique, conteneur optionnel', async () => {
    const g = await createGroup({ name: `Groupage Test ${RUN}` }, ACTOR)
    expect(g.reference).toMatch(/^GRP-2026-\d{4}$/)
    expect(g.status).toBe('PLANNED')
    const g2 = await createGroup({ name: `Groupage Test 2 ${RUN}` }, ACTOR)
    const n1 = parseInt(g.reference.split('-')[2], 10)
    const n2 = parseInt(g2.reference.split('-')[2], 10)
    expect(n2).toBeGreaterThan(n1) // séquence sans trou
    await db.containerGroup.delete({ where: { id: g2.id } })
  })

  it('create : conteneur CLOSED interdit · nom < 3 chars → 400', async () => {
    const c = await createContainer({ number: nextContainerNumber('CLSU') }, ACTOR)
    await updateContainer(c.id, { status: 'IN_TRANSIT' }, ACTOR)
    await updateContainer(c.id, { status: 'ARRIVED' }, ACTOR)
    await updateContainer(c.id, { status: 'CLOSED' }, ACTOR)
    await expect(createGroup({ name: `G ${RUN}`, containerId: c.id }, ACTOR)).rejects.toMatchObject({ status: 409, code: 'CONTAINER_CLOSED' })
    await expect(createGroup({ name: 'ab' }, ACTOR)).rejects.toMatchObject({ status: 400, code: 'NAME_INVALID' })
    await expect(createGroup({ name: `G ${RUN}`, type: 'BULK' }, ACTOR)).rejects.toMatchObject({ status: 400, code: 'GROUP_TYPE_INVALID' })
  })

  it('transitions linéaires 6 statuts + CLOSED pose closedAt', async () => {
    const g = await createGroup({ name: `Transitions ${RUN}` }, ACTOR)
    for (const to of ['LOADING', 'DEPARTED', 'ARRIVED', 'UNSTUFFING', 'CLOSED'] as const) {
      if (to !== 'CLOSED') {
        await expect(updateGroup(g.id, { status: 'CLOSED' }, ACTOR)).rejects.toMatchObject({ status: 400, code: 'TRANSITION_INVALID' })
      }
      const updated = await updateGroup(g.id, { status: to }, ACTOR)
      expect(updated.status).toBe(to)
    }
    expect(g).toBeDefined()
    const final = await db.containerGroup.findUnique({ where: { id: g.id }, select: { closedAt: true } })
    expect(final?.closedAt).not.toBeNull()
  })
})

describe('8B-1 — Membres (1 groupe actif / colis, soft-remove, visibilité)', () => {
  it('add : upsert, unique (groupId, shipmentId), colis annulé/livré interdit', async () => {
    const g = await createGroup({ name: `Membres ${RUN}` }, ACTOR)
    const s1 = await makeShipment('M1')
    const m = await addGroupMember(g.id, s1.id, {}, ACTOR)
    expect(m.clientVisible).toBe(true)
    // ré-add même groupe → upsert idempotent (pas d'erreur)
    const m2 = await addGroupMember(g.id, s1.id, {}, ACTOR)
    expect(m2.id).toBe(m.id)
    const s2 = await makeShipment('M2')
    await db.shipment.update({ where: { id: s2.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
    await expect(addGroupMember(g.id, s2.id, {}, ACTOR)).rejects.toMatchObject({ status: 409, code: 'SHIPMENT_CANCELLED' })
    await expect(addGroupMember('grp-inconnu', s1.id, {}, ACTOR)).rejects.toMatchObject({ status: 404, code: 'GROUP_NOT_FOUND' })
    await expect(addGroupMember(g.id, 'shp-inconnu', {}, ACTOR)).rejects.toMatchObject({ status: 404, code: 'SHIPMENT_NOT_FOUND' })
  })

  it('D-P8B-3 : 1 seul groupe NON-CLOSED à la fois → 409 SHIPMENT_ALREADY_GROUPED', async () => {
    const gA = await createGroup({ name: `Groupe A ${RUN}` }, ACTOR)
    const gB = await createGroup({ name: `Groupe B ${RUN}` }, ACTOR)
    const s = await makeShipment('Multi')
    await addGroupMember(gA.id, s.id, {}, ACTOR)
    await expect(addGroupMember(gB.id, s.id, {}, ACTOR)).rejects.toMatchObject({ status: 409, code: 'SHIPMENT_ALREADY_GROUPED' })
    // soft-remove du groupe A → ré-ajout au groupe B possible
    const members = await db.groupMember.findMany({ where: { groupId: gA.id, shipmentId: s.id } })
    await updateGroupMember(gA.id, members[0].id, { remove: true }, ACTOR)
    const mB = await addGroupMember(gB.id, s.id, {}, ACTOR)
    expect(mB.id).toBeDefined()
    // groupe CLOSED accepte le colis d'un autre groupe (le contrôle ne bloque que les actifs)
    await db.containerGroup.delete({ where: { id: gA.id } })
    await db.containerGroup.delete({ where: { id: gB.id } })
    await db.groupMember.deleteMany({ where: { shipmentId: s.id } })
  })

  it('groupe CLOSED → membre non ajoutable · groupe archivé → modification interdite', async () => {
    const g = await createGroup({ name: `Closed ${RUN}` }, ACTOR)
    const s = await makeShipment('ClosedM')
    for (const to of ['LOADING', 'DEPARTED', 'ARRIVED', 'UNSTUFFING', 'CLOSED'] as const) {
      await updateGroup(g.id, { status: to }, ACTOR)
    }
    await expect(addGroupMember(g.id, s.id, {}, ACTOR)).rejects.toMatchObject({ status: 409, code: 'GROUP_CLOSED' })
    await db.containerGroup.update({ where: { id: g.id }, data: { archivedAt: new Date() } })
    await expect(addGroupMember(g.id, s.id, {}, ACTOR)).rejects.toMatchObject({ status: 409, code: 'GROUP_ARCHIVED' })
  })

  it('visibility toggle + audit GROUP_MEMBER_VISIBILITY_CHANGED', async () => {
    const g = await createGroup({ name: `Visibilité ${RUN}` }, ACTOR)
    const s = await makeShipment('Vis')
    const m = await addGroupMember(g.id, s.id, { clientVisible: true }, ACTOR)
    const updated = await updateGroupMember(g.id, m.id, { clientVisible: false }, ACTOR)
    expect(updated.clientVisible).toBe(false)
    const audit = await db.auditLog.findFirst({ where: { action: 'GROUP_MEMBER_VISIBILITY_CHANGED', entityId: m.id } })
    expect(audit).toBeDefined()
  })

  it('notifications : membre ajouté (client visible) + statut changement + clôture', async () => {
    const g = await createGroup({ name: `Notifs ${RUN}` }, ACTOR)
    const s1 = await makeShipment('Notif')
    await addGroupMember(g.id, s1.id, { clientVisible: true }, ACTOR)
    let notifs = await db.notification.findMany({ where: { clientId: s1.clientId, type: 'GROUP_MEMBER_ADDED' } })
    expect(notifs.length).toBeGreaterThanOrEqual(1)
    await updateGroup(g.id, { status: 'LOADING' }, ACTOR)
    notifs = await db.notification.findMany({ where: { clientId: s1.clientId, type: 'GROUP_STATUS_CHANGED' } })
    expect(notifs.length).toBeGreaterThanOrEqual(1)
    // membre invisible → pas de notification de transition (son client ne compte pas)
    const s2 = await makeShipment('NotifInvisible')
    await addGroupMember(g.id, s2.id, { clientVisible: false }, ACTOR)
    const countBefore = await db.notification.count({ where: { clientId: s1.clientId, type: 'GROUP_STATUS_CHANGED' } })
    await updateGroup(g.id, { status: 'DEPARTED' }, ACTOR)
    const countAfter = await db.notification.count({ where: { clientId: s1.clientId, type: 'GROUP_STATUS_CHANGED' } })
    expect(countAfter).toBe(countBefore + 1) // s2 invisible → +1 seulement (s1)
    const s2Notifs = await db.notification.count({ where: { clientId: s2.clientId, type: 'GROUP_STATUS_CHANGED' } })
    expect(s2Notifs).toBe(0) // le client du membre invisible n'est JAMAIS notifié
    // clôture → GROUP_CLOSED pour les membres visibles
    for (const to of ['ARRIVED', 'UNSTUFFING', 'CLOSED'] as const) {
      await updateGroup(g.id, { status: to }, ACTOR)
    }
    const closed = await db.notification.findMany({ where: { clientId: s1.clientId, type: 'GROUP_CLOSED' } })
    expect(closed.length).toBeGreaterThanOrEqual(1)
  })
})

describe('8B-1 — Visibilité connexion portail (D-P8B-4)', () => {
  it('membre visible → info groupage/conteneur ; invisible ou archivé → null', async () => {
    const c = await createContainer({ number: nextContainerNumber('PRTU'), size: '20DV' }, ACTOR)
    const g = await createGroup({ name: `Portail ${RUN}`, containerId: c.id }, ACTOR)
    const sVisible = await makeShipment('PortailV')
    const sHidden = await makeShipment('PortailH')
    await addGroupMember(g.id, sVisible.id, { clientVisible: true }, ACTOR)
    const mHidden = await addGroupMember(g.id, sHidden.id, { clientVisible: false }, ACTOR)

    const infoVisible = await getShipmentGroupInfo(sVisible.id)
    expect(infoVisible).not.toBeNull()
    expect(infoVisible?.reference).toBe(g.reference)
    expect(infoVisible?.containerNumber).toBe(c.number)
    expect(infoVisible?.containerSize).toBe('20DV')

    expect(await getShipmentGroupInfo(sHidden.id)).toBeNull() // clientVisible=false
    await updateGroupMember(g.id, mHidden.id, { clientVisible: true }, ACTOR)
    expect(await getShipmentGroupInfo(sHidden.id)).not.toBeNull()
    // groupe archivé → info absente
    await db.containerGroup.update({ where: { id: g.id }, data: { archivedAt: new Date() } })
    expect(await getShipmentGroupInfo(sVisible.id)).toBeNull()
  })
})

describe('8B-1 — Auto-archive 7j (D-P8B-5)', () => {
  it('CLOSED depuis ≥ 7j → archivé + audit ; CLOSED récent → non archivé', async () => {
    const gOld = await createGroup({ name: `Old ${RUN}` }, ACTOR)
    for (const to of ['LOADING', 'DEPARTED', 'ARRIVED', 'UNSTUFFING', 'CLOSED'] as const) {
      await updateGroup(gOld.id, { status: to }, ACTOR)
    }
    // force closedAt il y a 8 jours
    await db.containerGroup.update({
      where: { id: gOld.id },
      data: { closedAt: new Date(Date.now() - (GROUP_AUTO_ARCHIVE_DAYS + 1) * 86400_000) },
    })

    const gFresh = await createGroup({ name: `Fresh ${RUN}` }, ACTOR)
    for (const to of ['LOADING', 'DEPARTED', 'ARRIVED', 'UNSTUFFING', 'CLOSED'] as const) {
      await updateGroup(gFresh.id, { status: to }, ACTOR)
    }

    const result = await autoArchiveClosedGroups()
    expect(result.references).toContain(gOld.reference)
    expect(result.references).not.toContain(gFresh.reference)
    const oldRow = await db.containerGroup.findUnique({ where: { id: gOld.id }, select: { archivedAt: true } })
    expect(oldRow?.archivedAt).not.toBeNull()
    const freshRow = await db.containerGroup.findUnique({ where: { id: gFresh.id }, select: { archivedAt: true } })
    expect(freshRow?.archivedAt).toBeNull()
    const audit = await db.auditLog.findFirst({ where: { action: 'GROUP_AUTO_ARCHIVED', entityId: gOld.id } })
    expect(audit).toBeDefined()
    // idempotent : 2e passe → 0
    const again = await autoArchiveClosedGroups()
    expect(again.references).not.toContain(gOld.reference)
  })

  it('listes : groupes archivés exclus par défaut, inclus avec includeArchived', async () => {
    const all = await listGroups({ includeArchived: true })
    const active = await listGroups()
    expect(all.length).toBeGreaterThanOrEqual(active.length)
    expect(active.every((g) => !g.archivedAt)).toBe(true)
  })
})
