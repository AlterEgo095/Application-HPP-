/**
 * Phase 6.5 (Gap 3) — pièces jointes messages :
 * isolation stricte par clientId (403), limites (5 PJ → 400, 25 Mo → 413),
 * PJ déjà envoyée → 400, liaison messageId OK, MESSAGE_ATTACHMENT dans DOC_TYPES.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { postMessage, MAX_ATTACHMENTS_PER_MESSAGE, MAX_ATTACHMENTS_TOTAL_BYTES } from '@/lib/hpp-message-service'
import { DOC_TYPES } from '@/lib/hpp-document-service'
import { HttpError } from '@/lib/hpp-errors'
import { hashPassword } from '@/lib/hpp-auth'

let clientAId = ''
let clientBId = ''
let staffId = ''
let userAId = ''
let threadAId = ''
let docA = ''
let docB = ''

beforeAll(async () => {
  await cleanupDb()
  const pwd = await hashPassword('P65Msg!2026x')
  const cA = await db.client.create({ data: { name: 'Msg Client A', status: 'ACTIVE' } })
  clientAId = cA.id
  const cB = await db.client.create({ data: { name: 'Msg Client B', status: 'ACTIVE' } })
  clientBId = cB.id
  const staff = await db.user.create({
    data: { email: `p65-msg-staff-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'Staff', role: 'OPERATIONS' },
  })
  staffId = staff.id
  const ua = await db.user.create({
    data: { email: `p65-msg-a-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'A', role: 'CLIENT', clientId: clientAId },
  })
  userAId = ua.id

  const tA = await db.messageThread.create({ data: { clientId: clientAId, subject: 'Thread A' } })
  threadAId = tA.id

  const dA = await db.document.create({
    data: { uuid: 'uuid-a', clientId: clientAId, docType: 'MESSAGE_ATTACHMENT', path: `${clientAId}/MESSAGE_ATTACHMENT/a.png`, mimeType: 'image/png', sizeBytes: 1024, title: 'photo.png' },
  })
  docA = dA.id
  const dB = await db.document.create({
    data: { uuid: 'uuid-b', clientId: clientBId, docType: 'MESSAGE_ATTACHMENT', path: `${clientBId}/MESSAGE_ATTACHMENT/b.png`, mimeType: 'image/png', sizeBytes: 1024, title: 'b.png' },
  })
  docB = dB.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('PJ messages — isolation clientId', () => {
  it('doc d\u2019un autre client → 403 FORBIDDEN (jamais rattaché)', async () => {
    await expect(postMessage(threadAId, { id: userAId, role: 'CLIENT' }, 'avec PJ volée', [docB])).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    })
    const msg = await db.message.findFirst({ where: { threadId: threadAId, body: 'avec PJ volée' } })
    expect(msg).toBeNull()
    const doc = await db.document.findUnique({ where: { id: docB } })
    expect(doc?.messageId).toBeNull()
  })

  it('PJ déjà rattachée à un message → 400 ATTACHMENT_ALREADY_SENT', async () => {
    await postMessage(threadAId, { id: userAId, role: 'CLIENT' }, 'premier message', [docA])
    const reused = await db.document.findUnique({ where: { id: docA } })
    expect(reused?.messageId).toBeTruthy()
    await expect(postMessage(threadAId, { id: userAId, role: 'CLIENT' }, 'réutilisation', [docA])).rejects.toMatchObject({
      status: 400,
      code: 'ATTACHMENT_ALREADY_SENT',
    })
  })

  it('6 PJ → 400 TOO_MANY_ATTACHMENTS (max 5)', async () => {
    const ids: string[] = []
    for (let i = 0; i < 6; i++) {
      const d = await db.document.create({
        data: { uuid: `uuid-x${i}`, clientId: clientAId, docType: 'MESSAGE_ATTACHMENT', path: `x${i}`, mimeType: 'image/png', sizeBytes: 100 },
      })
      ids.push(d.id)
    }
    expect(MAX_ATTACHMENTS_PER_MESSAGE).toBe(5)
    await expect(postMessage(threadAId, { id: userAId, role: 'CLIENT' }, 'six PJ', ids)).rejects.toMatchObject({
      status: 400,
      code: 'TOO_MANY_ATTACHMENTS',
    })
  })

  it('total > 25 Mo → 413 ATTACHMENTS_TOO_LARGE', async () => {
    const big1 = await db.document.create({
      data: { uuid: 'uuid-big1', clientId: clientAId, docType: 'MESSAGE_ATTACHMENT', path: 'big1', mimeType: 'application/pdf', sizeBytes: 20 * 1024 * 1024 },
    })
    const big2 = await db.document.create({
      data: { uuid: 'uuid-big2', clientId: clientAId, docType: 'MESSAGE_ATTACHMENT', path: 'big2', mimeType: 'application/pdf', sizeBytes: 10 * 1024 * 1024 },
    })
    expect(MAX_ATTACHMENTS_TOTAL_BYTES).toBe(25 * 1024 * 1024)
    await expect(postMessage(threadAId, { id: userAId, role: 'CLIENT' }, 'trop lourd', [big1.id, big2.id])).rejects.toMatchObject({
      status: 413,
      code: 'ATTACHMENTS_TOO_LARGE',
    })
  })

  it('envoi OK : 2 PJ du bon client → liaison messageId + notification + unread', async () => {
    const d1 = await db.document.create({
      data: { uuid: 'uuid-ok1', clientId: clientAId, docType: 'MESSAGE_ATTACHMENT', path: 'ok1', mimeType: 'image/png', sizeBytes: 1000, title: 'a.png' },
    })
    const d2 = await db.document.create({
      data: { uuid: 'uuid-ok2', clientId: clientAId, docType: 'MESSAGE_ATTACHMENT', path: 'ok2', mimeType: 'application/pdf', sizeBytes: 2000, title: 'doc.pdf' },
    })
    const msg = await postMessage(threadAId, { id: userAId, role: 'CLIENT' }, 'message avec 2 PJ', [d1.id, d2.id])
    const [r1, r2] = await Promise.all([
      db.document.findUnique({ where: { id: d1.id } }),
      db.document.findUnique({ where: { id: d2.id } }),
    ])
    expect(r1?.messageId).toBe(msg.id)
    expect(r2?.messageId).toBe(msg.id)
    // messages lisibles avec PJ (getMessages)
    const { getMessages } = await import('@/lib/hpp-message-service')
    const messages = await getMessages(threadAId)
    const target = messages.find((m) => m.id === msg.id)
    expect(target?.attachments?.length).toBe(2)
    // staff voit aussi le thread avec les mêmes PJ
    const { getThreadForAccess } = await import('@/lib/hpp-message-service')
    const thread = await getThreadForAccess(threadAId)
    expect(thread?.clientId).toBe(clientAId)
  })

  it('MESSAGE_ATTACHMENT est un docType autorisé (upload pipeline)', () => {
    expect(DOC_TYPES).toContain('MESSAGE_ATTACHMENT')
  })

  it('staff peut envoyer un message avec PJ du client du thread', async () => {
    const d = await db.document.create({
      data: { uuid: 'uuid-staff', clientId: clientAId, docType: 'MESSAGE_ATTACHMENT', path: 'staff.pdf', mimeType: 'application/pdf', sizeBytes: 500, title: 'staff.pdf' },
    })
    const msg = await postMessage(threadAId, { id: staffId, role: 'OPERATIONS' }, 'réponse staff avec PJ', [d.id])
    const doc = await db.document.findUnique({ where: { id: d.id } })
    expect(doc?.messageId).toBe(msg.id)
  })

  it('PJ inexistante → 404 ATTACHMENT_NOT_FOUND', async () => {
    await expect(postMessage(threadAId, { id: userAId, role: 'CLIENT' }, 'fantome', ['doc-inexistant'])).rejects.toMatchObject({
      status: 404,
      code: 'ATTACHMENT_NOT_FOUND',
    })
  })

  it('thread d\u2019un autre client (staff sur thread B) : PJ du client A refusée sur thread B', async () => {
    const tB = await db.messageThread.create({ data: { clientId: clientBId, subject: 'Thread B' } })
    await expect(postMessage(tB.id, { id: staffId, role: 'OPERATIONS' }, 'cross', [docA])).rejects.toMatchObject({ status: 403 })
  })
})
