/**
 * Tests Phase 8C — service hpp-mass-message.ts (couverture ≥ 85%).
 * Couvre : resolveRecipients (5 targetTypes), preview (count+sample+delivery),
 * send (tx atomique, séquence MSG, chunks, email defer), re-check count,
 * rate limit 429, cas limites (0 destinataire, enums invalides).
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  resolveRecipients,
  previewMassMessage,
  sendMassMessage,
  consumeMassRateLimit,
  normalizeChannels,
  massMessageInputSchema,
  getMassMessageById,
  listMassMessages,
  MassMessageError,
  MASS_CATEGORIES,
  MASS_TARGET_TYPES,
  MASS_CHANNELS,
} from '@/lib/hpp-mass-message'

const YEAR = new Date().getFullYear()

let admin: { id: string; role: string }
let clients: { id: string; name: string }[]

async function seedBase() {
  admin = await db.user.create({
    data: { email: 'admin-msg@test.hpp', passwordHash: 'x', name: 'Admin MSG', role: 'ADMIN', isActive: true },
  })
  clients = []
  for (let i = 0; i < 5; i++) {
    const c = await db.client.create({
      data: { name: `Client ${i}`, status: 'ACTIVE', email: `client${i}@test.hpp` },
    })
    clients.push(c)
  }
  // 1 client archivé + 1 pending — ne doivent JAMAIS recevoir
  await db.client.create({ data: { name: 'Archivé', status: 'ACTIVE', archivedAt: new Date() } })
  await db.client.create({ data: { name: 'Pending', status: 'PENDING' } })
}

beforeEach(async () => {
  await cleanupDb()
  await seedBase()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('enums stricts (D-P8C-1/2/3)', () => {
  it('expose exactement 4 catégories, 5 cibles, 3 canaux', () => {
    expect([...MASS_CATEGORIES]).toEqual(['ANNOUNCEMENT', 'MEETING', 'INFO', 'ALERT'])
    expect([...MASS_TARGET_TYPES]).toEqual(['ALL_CLIENTS', 'ALL_STAFF', 'TAG', 'GROUP', 'CUSTOM_LIST'])
    expect([...MASS_CHANNELS]).toEqual(['IN_APP', 'PUSH', 'EMAIL'])
  })

  it('rejette une catégorie hors enum', () => {
    const r = massMessageInputSchema.safeParse({
      category: 'PROMO', title: 'Titre valide', content: 'Contenu', channels: ['IN_APP'], targetType: 'ALL_CLIENTS',
    })
    expect(r.success).toBe(false)
  })

  it('rejette un targetType hors enum', () => {
    const r = massMessageInputSchema.safeParse({
      category: 'INFO', title: 'Titre valide', content: 'Contenu', channels: ['IN_APP'], targetType: 'EVERYONE',
    })
    expect(r.success).toBe(false)
  })

  it('exige un tag pour TAG et clientIds pour CUSTOM_LIST', () => {
    const tag = massMessageInputSchema.safeParse({
      category: 'INFO', title: 'Titre', content: 'C', channels: ['IN_APP'], targetType: 'TAG', targetData: {},
    })
    expect(tag.success).toBe(false)
    const custom = massMessageInputSchema.safeParse({
      category: 'INFO', title: 'Titre', content: 'C', channels: ['IN_APP'], targetType: 'CUSTOM_LIST', targetData: { clientIds: [] },
    })
    expect(custom.success).toBe(false)
  })
})

describe('resolveRecipients — 5 targetTypes', () => {
  it('ALL_CLIENTS : uniquement actifs non-archivés', async () => {
    const r = await resolveRecipients('ALL_CLIENTS')
    expect(r.clientIds.sort()).toEqual(clients.map((c) => c.id).sort())
    expect(r.total).toBe(5)
    expect(r.breakdown).toEqual({ clients: 5, staff: 0, filtered: 0 })
  })

  it('ALL_STAFF : ADMIN/COMMERCIAL/OPERATIONS actifs, pas les CLIENT', async () => {
    await db.user.create({ data: { email: 'comm@test.hpp', passwordHash: 'x', name: 'Com', role: 'COMMERCIAL', isActive: true } })
    await db.user.create({ data: { email: 'ops-inactif@test.hpp', passwordHash: 'x', name: 'OpsOff', role: 'OPERATIONS', isActive: false } })
    await db.user.create({ data: { email: 'client-user@test.hpp', passwordHash: 'x', name: 'ClientUser', role: 'CLIENT', isActive: true } })
    const r = await resolveRecipients('ALL_STAFF')
    expect(r.staffIds).toHaveLength(2)
    expect(r.total).toBe(2)
    expect(r.clientIds).toHaveLength(0)
  })

  it('TAG : clients actifs portant le tag, dédoublonnés', async () => {
    await db.clientTag.createMany({
      data: clients.slice(0, 2).map((c) => ({ clientId: c.id, tag: 'VIP', createdBy: admin.id })),
    })
    const r = await resolveRecipients('TAG', { tag: 'VIP' })
    expect(r.clientIds.sort()).toEqual(clients.slice(0, 2).map((c) => c.id).sort())
  })

  it('TAG sans tag → INVALID_INPUT', async () => {
    await expect(resolveRecipients('TAG', {})).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('GROUP : liste sauvegardée, filtrage des clients inactifs', async () => {
    const list = await db.savedRecipientList.create({
      data: {
        name: 'VIP test',
        clientIds: JSON.stringify([clients[0].id, clients[1].id, 'id-fantome']),
        createdBy: admin.id,
      },
    })
    const r = await resolveRecipients('GROUP', { listId: list.id })
    expect(r.clientIds.sort()).toEqual([clients[0].id, clients[1].id].sort())
    expect(r.breakdown.filtered).toBe(1)
  })

  it('GROUP avec liste supprimée (soft-delete) → TARGET_MISSING', async () => {
    const list = await db.savedRecipientList.create({
      data: { name: 'Fantôme', clientIds: '[]', createdBy: admin.id, deletedAt: new Date() },
    })
    await expect(resolveRecipients('GROUP', { listId: list.id })).rejects.toMatchObject({ code: 'TARGET_MISSING' })
  })

  it('CUSTOM_LIST : filtre actifs + compte les filtrés', async () => {
    const r = await resolveRecipients('CUSTOM_LIST', { clientIds: [clients[0].id, 'id-fantome'] })
    expect(r.clientIds).toEqual([clients[0].id])
    expect(r.breakdown.filtered).toBe(1)
  })

  it('CUSTOM_LIST vide → INVALID_INPUT', async () => {
    await expect(resolveRecipients('CUSTOM_LIST', { clientIds: [] })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })
})

describe('previewMassMessage', () => {
  it('renvoie count + sample 5 + delivery estimé', async () => {
    const preview = await previewMassMessage({
      category: 'ANNOUNCEMENT',
      title: 'Fermeture exceptionnelle',
      content: 'Nos bureaux seront fermés.',
      channels: ['IN_APP', 'PUSH', 'EMAIL'],
      targetType: 'ALL_CLIENTS',
      targetData: {},
    })
    expect(preview.total).toBe(5)
    expect(preview.sample.length).toBeLessThanOrEqual(5)
    expect(preview.sample.every((s) => s.kind === 'client')).toBe(true)
    expect(preview.delivery.inApp).toBe(5)
    expect(typeof preview.delivery.push).toBe('number')
    expect(typeof preview.delivery.email).toBe('number')
  })

  it('0 destinataire → EMPTY_RECIPIENTS (400)', async () => {
    await expect(
      previewMassMessage({ category: 'INFO', title: 'Titre', content: 'C', channels: ['IN_APP'], targetType: 'TAG', targetData: { tag: 'inexistant' } }),
    ).rejects.toMatchObject({ code: 'EMPTY_RECIPIENTS' })
  })
})

describe('sendMassMessage', () => {
  const baseInput = {
    category: 'MEETING',
    title: 'Assemblée générale 2026',
    content: 'Vous êtes conviés le 15 janvier.',
    channels: ['IN_APP'],
    targetType: 'ALL_CLIENTS',
    targetData: {},
  }

  it('send ALL_CLIENTS : séquence MSG-YYYY-NNNN, 5 notifications IN_APP, audit', async () => {
    const res = await sendMassMessage(baseInput, { id: admin.id, role: 'ADMIN' })
    expect(res.reference).toBe(`MSG-${YEAR}-0001`)
    expect(res.recipientCount).toBe(5)
    expect(res.sentCount).toBe(5)
    expect(res.failedCount).toBe(0)

    const rows = await db.notification.findMany({ where: { type: 'MASS_MESSAGE' } })
    expect(rows).toHaveLength(5)
    expect(rows.every((r) => r.channel === 'IN_APP' && r.category === 'MEETING' && r.clientId)).toBe(true)
    expect(rows.every((r) => r.meta?.includes('MSG-'))).toBe(true)

    const audit = await db.auditLog.findFirst({ where: { action: 'MASS_MESSAGE_SENT' } })
    expect(audit).toBeTruthy()
    expect(audit?.entity).toBe('MassMessage')

    const msg = await db.massMessage.findUnique({ where: { reference: res.reference } })
    expect(msg?.sentBy).toBe(admin.id)
    expect(msg?.recipientCount).toBe(5)
    expect(msg?.sentCount).toBe(5)
    expect(msg?.sentAt).toBeTruthy()
  })

  it('send ALL_STAFF : notifications avec userId (pas clientId)', async () => {
    await db.user.create({ data: { email: 'ops@test.hpp', passwordHash: 'x', name: 'Ops', role: 'OPERATIONS', isActive: true } })
    const res = await sendMassMessage(
      { ...baseInput, targetType: 'ALL_STAFF', category: 'ALERT', title: 'Intervention serveur' },
      { id: admin.id, role: 'ADMIN' },
    )
    expect(res.recipientCount).toBe(2)
    const rows = await db.notification.findMany({ where: { type: 'MASS_MESSAGE' } })
    expect(rows.every((r) => r.userId && !r.clientId)).toBe(true)
  })

  it('canaux EMAIL : lignes defer PENDING hors IN_APP (fallback silencieux)', async () => {
    await db.user.create({
      data: { email: 'clientlink@test.hpp', passwordHash: 'x', name: 'ClientLink', role: 'CLIENT', isActive: true, clientId: clients[0].id },
    })
    const res = await sendMassMessage(
      { ...baseInput, channels: ['IN_APP', 'EMAIL'], targetType: 'CUSTOM_LIST', targetData: { clientIds: [clients[0].id] } },
      { id: admin.id, role: 'ADMIN' },
    )
    expect(res.sentCount).toBe(1)
    const emailRows = await db.notification.findMany({ where: { channel: 'EMAIL', type: 'MASS_MESSAGE' } })
    expect(emailRows).toHaveLength(1)
    expect(emailRows[0].deliveryStatus).toBe('PENDING')
  })

  it('séquence continue sans trou : 2 sends → 0001 puis 0002', async () => {
    const a = await sendMassMessage({ ...baseInput, title: 'Premier' }, { id: admin.id })
    const b = await sendMassMessage({ ...baseInput, title: 'Deuxième' }, { id: admin.id })
    expect(a.reference).toBe(`MSG-${YEAR}-0001`)
    expect(b.reference).toBe(`MSG-${YEAR}-0002`)
  })

  it('batch chunks 100 : 105 clients → 105 notifications créées', async () => {
    const bulk = Array.from({ length: 100 }, (_, i) => ({ name: `Bulk ${i}`, status: 'ACTIVE' }))
    await db.client.createMany({ data: bulk })
    const res = await sendMassMessage(baseInput, { id: admin.id })
    // 5 seed + 100 bulk = 105 destinataires
    expect(res.recipientCount).toBe(105)
    expect(res.sentCount).toBe(105)
    const rows = await db.notification.count({ where: { type: 'MASS_MESSAGE' } })
    expect(rows).toBe(105)
  })

  it('re-check count : drift preview→send → COUNT_DRIFT 400, rien envoyé', async () => {
    await expect(sendMassMessage(baseInput, { id: admin.id }, { expectedCount: 999 })).rejects.toMatchObject({
      code: 'COUNT_DRIFT',
      details: { expectedCount: 999, actualCount: 5 },
    })
    expect(await db.massMessage.count()).toBe(0)
    expect(await db.notification.count()).toBe(0)
  })

  it('0 destinataire → EMPTY_RECIPIENTS, rien persisté', async () => {
    await expect(
      sendMassMessage({ ...baseInput, targetType: 'TAG', targetData: { tag: 'personne' } }, { id: admin.id }),
    ).rejects.toMatchObject({ code: 'EMPTY_RECIPIENTS' })
    expect(await db.massMessage.count()).toBe(0)
  })

  it('input invalide → INVALID_INPUT (400), rien persisté', async () => {
    await expect(sendMassMessage({ ...baseInput, category: 'PROMO' }, { id: admin.id })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    await expect(sendMassMessage({ ...baseInput, title: 'ab' }, { id: admin.id })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(await db.massMessage.count()).toBe(0)
  })

  it('rate limit 5/min/user (D-P8C-5) : 6e appel → RATE_LIMIT 429', async () => {
    const key = `rl-user-${Date.now()}-${Math.random().toString(36).slice(2)}`
    for (let i = 0; i < 5; i++) await expect(consumeMassRateLimit(key)).resolves.toBeUndefined()
    await expect(consumeMassRateLimit(key)).rejects.toMatchObject({ code: 'RATE_LIMIT' })
    // un autre user n'est pas impacté
    await expect(consumeMassRateLimit(`${key}-other`)).resolves.toBeUndefined()
  })

  it('le rate limit bloque le 6e send du même acteur', async () => {
    const key = admin.id // clé stable = l'actor lui-même
    // 5 sends consécutifs passent, le 6e doit être limité
    for (let i = 0; i < 5; i++) {
      await sendMassMessage({ ...baseInput, title: `Send ${i}` }, { id: key })
    }
    await expect(sendMassMessage({ ...baseInput, title: 'Bloqué' }, { id: key })).rejects.toMatchObject({ code: 'RATE_LIMIT' })
    expect(await db.massMessage.count()).toBe(5)
  })
})

describe('normalizeChannels', () => {
  it('IN_APP toujours présent + dédoublonnage + ordre stable', () => {
    expect(normalizeChannels(['PUSH'])).toEqual(['IN_APP', 'PUSH'])
    expect(normalizeChannels(['EMAIL', 'IN_APP', 'EMAIL'])).toEqual(['IN_APP', 'EMAIL'])
    expect(normalizeChannels([])).toEqual(['IN_APP'])
    expect(normalizeChannels(['EMAIL', 'PUSH', 'IN_APP'])).toEqual(['IN_APP', 'PUSH', 'EMAIL'])
  })
})

describe('lecture + listing (8C-2)', () => {
  it('getMassMessageById : parse channels/targetData ; inconnu → null', async () => {
    const res = await sendMassMessage(
      { category: 'INFO', title: 'Titre info', content: 'Contenu', channels: ['IN_APP', 'PUSH'], targetType: 'ALL_CLIENTS', targetData: { tag: 'x' } },
      { id: admin.id },
    )
    const got = await getMassMessageById(res.id)
    expect(got).toBeTruthy()
    expect(got?.channels).toEqual(['IN_APP', 'PUSH'])
    expect(got?.targetData).toEqual({ tag: 'x' })
    expect(got?.sender?.id).toBe(admin.id)
    expect(await getMassMessageById('id-inexistant')).toBeNull()
  })

  it('getMassMessageById : JSON corrompu → fallbacks sûrs', async () => {
    const res = await sendMassMessage(
      { category: 'INFO', title: 'Titre', content: 'C', channels: ['IN_APP'], targetType: 'ALL_CLIENTS', targetData: {} },
      { id: admin.id },
    )
    await db.massMessage.update({ where: { id: res.id }, data: { channels: 'pas-du-json', targetData: '[1,2]' } })
    const got = await getMassMessageById(res.id)
    expect(got?.channels).toEqual(['IN_APP'])
    expect(got?.targetData).toEqual({})
  })

  it('listMassMessages : pagination + filtre catégorie', async () => {
    for (const [i, cat] of ['ALERT', 'INFO', 'ALERT'].entries()) {
      await sendMassMessage(
        { category: cat, title: `Msg ${i}`, content: 'C', channels: ['IN_APP'], targetType: 'ALL_CLIENTS', targetData: {} },
        { id: admin.id },
      )
    }
    const all = await listMassMessages({ page: 1, pageSize: 2 })
    expect(all.total).toBe(3)
    expect(all.items).toHaveLength(2)
    expect(all.page).toBe(1)
    const page2 = await listMassMessages({ page: 2, pageSize: 2 })
    expect(page2.items).toHaveLength(1)
    const alerts = await listMassMessages({ category: 'ALERT' })
    expect(alerts.total).toBe(2)
    expect(alerts.items.every((m) => m.category === 'ALERT')).toBe(true)
  })
})

describe('branches push + delivery estimé', () => {
  it('send avec PUSH : succès sans crash (push no-op sans clés VAPID)', async () => {
    const res = await sendMassMessage(
      { category: 'ANNOUNCEMENT', title: 'Nouveauté', content: 'Nouvelle fonctionnalité.', channels: ['IN_APP', 'PUSH'], targetType: 'ALL_CLIENTS', targetData: {} },
      { id: admin.id },
    )
    expect(res.sentCount).toBe(5)
  })

  it('preview ALL_STAFF : sample de type staff', async () => {
    const preview = await previewMassMessage({
      category: 'MEETING',
      title: 'Réunion équipe',
      content: 'Demain 9h.',
      channels: ['IN_APP'],
      targetType: 'ALL_STAFF',
      targetData: {},
    })
    expect(preview.total).toBe(1)
    expect(preview.sample).toHaveLength(1)
    expect(preview.sample[0].kind).toBe('staff')
  })

  it('preview delivery : push subs + emails des users clients liés comptés', async () => {
    const u = await db.user.create({
      data: { email: 'link2@test.hpp', passwordHash: 'x', name: 'Link2', role: 'CLIENT', isActive: true, clientId: clients[0].id },
    })
    await db.pushSubscription.create({
      data: { userId: u.id, endpoint: 'https://push.test/ep1', p256dh: 'k', auth: 'a' },
    })
    const preview = await previewMassMessage({
      category: 'ALERT',
      title: 'Alerte retard',
      content: 'Retard de 48h.',
      channels: ['IN_APP', 'PUSH', 'EMAIL'],
      targetType: 'CUSTOM_LIST',
      targetData: { clientIds: [clients[0].id] },
    })
    expect(preview.delivery.push).toBe(1)
    expect(preview.delivery.email).toBe(1)
  })
})
