/**
 * Phase 5 — tests hpp-claim-service + hpp-message-service : transitions,
 * résolution obligatoire, thread rattaché, unread counters, isolation
 * thread/claim par clientId, audit.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { createClaim, transitionClaim, CLAIM_TRANSITIONS, assertClaimTransition } from '@/lib/hpp-claim-service'
import { getMessages, getThreadForAccess, listThreadsForClient, listThreadsForStaff, markThreadRead, postMessage } from '@/lib/hpp-message-service'
import { HttpError } from '@/lib/hpp-errors'
import { cleanupDb } from './cleanup'

let clientAId = ''
let clientBId = ''
let staffId = ''
let clientAUserId = ''
let clientBUserId = ''

beforeAll(async () => {
  await cleanupDb()
  const ca = await db.client.create({ data: { name: 'P5 Client A', status: 'ACTIVE' } })
  const cb = await db.client.create({ data: { name: 'P5 Client B', status: 'ACTIVE' } })
  clientAId = ca.id
  clientBId = cb.id
  const staff = await db.user.create({
    data: { email: `p5-staff-${Date.now()}@test.hpph.net`, passwordHash: 'x', name: 'P5 Staff', role: 'ADMIN' },
  })
  staffId = staff.id
  const ua = await db.user.create({
    data: { email: `p5-clienta-${Date.now()}@test.hpph.net`, passwordHash: 'x', name: 'P5 Client A', role: 'CLIENT', clientId: clientAId },
  })
  clientAUserId = ua.id
  const ub = await db.user.create({
    data: { email: `p5-clientb-${Date.now()}@test.hpph.net`, passwordHash: 'x', name: 'P5 Client B', role: 'CLIENT', clientId: clientBId },
  })
  clientBUserId = ub.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('Machine à états réclamation', () => {
  it('transitions valides', () => {
    expect(() => assertClaimTransition('OPEN', 'IN_REVIEW')).not.toThrow()
    expect(() => assertClaimTransition('OPEN', 'RESOLVED')).not.toThrow()
    expect(() => assertClaimTransition('OPEN', 'REJECTED')).not.toThrow()
    expect(() => assertClaimTransition('IN_REVIEW', 'RESOLVED')).not.toThrow()
    expect(() => assertClaimTransition('IN_REVIEW', 'OPEN')).not.toThrow()
  })
  it('terminaux + invalides → 400', () => {
    expect(CLAIM_TRANSITIONS['RESOLVED']).toEqual([])
    expect(() => assertClaimTransition('RESOLVED', 'OPEN')).toThrow(HttpError)
    expect(() => assertClaimTransition('REJECTED', 'IN_REVIEW')).toThrow(HttpError)
    expect(() => assertClaimTransition('OPEN', 'CLOSED')).toThrow(HttpError)
  })
})

describe('createClaim', () => {
  it('client : REC numéroté + type + thread rattaché + audit + notification staff', async () => {
    const claim = await createClaim({
      clientId: clientAId,
      subject: 'Carton endommagé',
      description: 'Le carton n°2 était ouvert à la réception, contenu abîmé.',
      type: 'DAMAGE',
      createdBy: clientAUserId,
      actorRole: 'CLIENT',
    })
    expect(claim.reference).toMatch(/^REC-\d{4}-\d{4}$/)
    expect(claim.type).toBe('DAMAGE')
    expect(claim.status).toBe('OPEN')

    const thread = await db.messageThread.findFirst({ where: { claimId: claim.id } })
    expect(thread).not.toBeNull()
    expect(thread!.clientId).toBe(clientAId)

    const audit = await db.auditLog.findFirst({ where: { entity: 'Claim', action: 'CREATE', entityId: claim.id } })
    expect(audit).not.toBeNull()
    const notifs = await db.notification.findMany({ where: { type: 'CLAIM_NEW', userId: { not: null } } })
    expect(notifs.length).toBeGreaterThanOrEqual(1) // notifyStaff → ADMIN
  })

  it('shipment d un autre client → 403', async () => {
    const s = await db.shipment.create({
      data: { clientId: clientBId, number: 'EXP-P5-0001', trackingId: 'TRK-P5-0001', origin: 'A', destination: 'B' },
    })
    await expect(
      createClaim({ clientId: clientAId, subject: 'Test', description: 'Description suffisante ici.', shipmentId: s.id, createdBy: clientAUserId, actorRole: 'CLIENT' }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('type invalide → 400', async () => {
    await expect(
      createClaim({ clientId: clientAId, subject: 'Test', description: 'Description suffisante ici.', type: 'HACK' as never, createdBy: clientAUserId, actorRole: 'CLIENT' }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_TYPE' })
  })
})

describe('transitionClaim', () => {
  let claimId = ''
  beforeAll(async () => {
    const c = await createClaim({
      clientId: clientAId,
      subject: 'Retard livraison',
      description: 'Le colis devait arriver il y a 10 jours.',
      type: 'DELAY',
      createdBy: clientAUserId,
      actorRole: 'CLIENT',
    })
    claimId = c.id
  })

  it('OPEN → IN_REVIEW (pas de résolution requise)', async () => {
    const c = await transitionClaim(claimId, 'IN_REVIEW', { actorId: staffId, actorRole: 'ADMIN' })
    expect(c.status).toBe('IN_REVIEW')
    expect(c.resolvedAt).toBeNull()
  })

  it('résolution sans texte → 400 RESOLUTION_REQUIRED', async () => {
    await expect(transitionClaim(claimId, 'RESOLVED', { actorId: staffId, actorRole: 'ADMIN' })).rejects.toMatchObject({
      status: 400,
      code: 'RESOLUTION_REQUIRED',
    })
  })

  it('RESOLVED avec texte : resolvedAt/By + message dans le thread + notification client', async () => {
    const c = await transitionClaim(claimId, 'RESOLVED', { resolution: 'Remboursement des frais de transport émis.', actorId: staffId, actorRole: 'ADMIN' })
    expect(c.status).toBe('RESOLVED')
    expect(c.resolvedBy).toBe(staffId)
    expect(c.resolvedAt).not.toBeNull()

    const thread = await db.messageThread.findFirst({ where: { claimId } })
    const msgs = await db.message.findMany({ where: { threadId: thread!.id }, orderBy: { createdAt: 'asc' } })
    const last = msgs[msgs.length - 1]
    expect(last.body).toContain('RESOLVED')
    expect(last.senderRole).toBe('STAFF')

    const notif = await db.notification.findFirst({ where: { type: 'CLAIM_STATUS', clientId: clientAId }, orderBy: { createdAt: 'desc' } })
    expect(notif).not.toBeNull()
  })

  it('terminal : plus de transition', async () => {
    await expect(transitionClaim(claimId, 'IN_REVIEW', { actorId: staffId, actorRole: 'ADMIN' })).rejects.toThrow(HttpError)
  })
})

describe('Messages — threads, unread, isolation', () => {
  let threadAId = ''

  beforeAll(async () => {
    const t = await db.messageThread.create({
      data: { clientId: clientAId, subject: 'Question facture', createdBy: clientAUserId },
    })
    threadAId = t.id
    await postMessage(threadAId, { id: clientAUserId, role: 'CLIENT' }, 'Bonjour, une question sur ma facture FAC-2026-0001.')
  })

  it('postMessage CLIENT → unreadByStaff++ ; STAFF → unreadByClient++', async () => {
    let t = await db.messageThread.findUnique({ where: { id: threadAId } })
    expect(t!.unreadByStaff).toBe(1)

    await postMessage(threadAId, { id: staffId, role: 'ADMIN' }, 'Bonjour ! Nous vérifions et revenons vers vous.')
    t = await db.messageThread.findUnique({ where: { id: threadAId } })
    expect(t!.unreadByClient).toBe(1)
    expect(t!.unreadByStaff).toBe(0) // répondu → staff à jour
  })

  it('markThreadRead remet le compteur à 0', async () => {
    await markThreadRead(threadAId, true, clientAUserId)
    const t = await db.messageThread.findUnique({ where: { id: threadAId } })
    expect(t!.unreadByClient).toBe(0)
    const msgs = await getMessages(threadAId)
    for (const m of msgs.filter((x) => x.senderRole === 'STAFF')) expect(m.readAt).not.toBeNull()
  })

  it('getThreadForAccess : client B → null (isolation)', async () => {
    expect(await getThreadForAccess(threadAId, clientBId)).toBeNull()
    expect(await getThreadForAccess(threadAId, clientAId)).not.toBeNull()
    expect(await getThreadForAccess(threadAId)).not.toBeNull() // staff (sans clientId)
  })

  it('listThreadsForClient : A voit son thread, B ne voit rien', async () => {
    const ta = await listThreadsForClient(clientAId)
    expect(ta.map((t) => t.id)).toContain(threadAId)
    const tb = await listThreadsForClient(clientBId)
    expect(tb).toHaveLength(0)
  })

  it('listThreadsForStaff : voit tous les threads (avec client)', async () => {
    const all = await listThreadsForStaff()
    expect(all.length).toBeGreaterThanOrEqual(1)
    expect(all[0].client?.name).toBeDefined()
  })

  it('message > 2000 chars tronqué (slice serveur)', async () => {
    const m = await postMessage(threadAId, { id: clientAUserId, role: 'CLIENT' }, 'x'.repeat(3000))
    expect(m.body.length).toBe(2000)
  })
})

describe('Claim + thread : isolation complète', () => {
  it('claim de A : ni B ni ses threads accessibles', async () => {
    const claim = await db.claim.findFirst({ where: { clientId: clientAId } })
    const stolen = await db.claim.findFirst({ where: { id: claim!.id, clientId: clientBId } })
    expect(stolen).toBeNull()
    const thread = await db.messageThread.findFirst({ where: { claimId: claim!.id } })
    expect(await getThreadForAccess(thread!.id, clientBId)).toBeNull()
  })
})
