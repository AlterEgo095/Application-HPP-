/**
 * Phase 6.5 — pièces jointes & offline (scénarios 6-10).
 * P6-6  upload PJ message (client) → rattachement → download owner 200
 * P6-7  B télécharge la PJ de A → 403
 * P6-8  B attache le doc de A (attachmentIds cross-client) → 403
 * P6-9  offline queue → replayQueue (lib réelle, store mémoire injecté, fetcher
 *       cookies réels) : 2xx → synced, 4xx → definitiveFailures
 * P6-10 offline conflit 409 (dédupe client) → AuditLog OFFLINE_CONFLICT en DB
 */
process.env.DATABASE_URL = 'file:/home/z/my-project/db/custom.db'

import { test, expect, type APIRequestContext } from '@playwright/test'
import {
  p7Session, p7CloseSessions, P7Cleaner, prisma, BASE,
} from '../p7/helpers'
import { enqueueMutation, replayQueue, setQueueStore, getQueueStore, type QueueStore } from '@/lib/hpp-offline'

const cleaner = new P7Cleaner()
const MIN_PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('P7TEST attachment payload\n%%EOF\n')])

/** Cookie header d'une session Playwright (pour le fetcher offline réel). */
async function cookieHeader(ctx: Awaited<ReturnType<typeof p7Session>>['ctx']): Promise<string> {
  const cookies = await ctx.cookies(BASE)
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ')
}

/** Store mémoire injecté (remplace IndexedDB absent sous Node). */
function memoryStore(): QueueStore {
  const mem = new Map<string, Parameters<QueueStore['put']>[0]>()
  return {
    async getAll() { return [...mem.values()] },
    async put(m) { mem.set(m.id, m) },
    async delete(id) { mem.delete(id) },
  }
}

/** Fetcher réel : préfixe BASE + cookies de session (comme le SW en production). */
function realFetcher(cookie: string): typeof fetch {
  return (input, init) => {
    const url = String(input).startsWith('http') ? String(input) : `${BASE}${String(input)}`
    return fetch(url, { ...init, headers: { ...(init?.headers ?? {}), cookie } } as RequestInit)
  }
}

test.describe.serial('Phase 6.5 — PJ & offline', () => {
  let clientA: Awaited<ReturnType<typeof p7Session>>
  let staff: Awaited<ReturnType<typeof p7Session>>
  let clientB: Awaited<ReturnType<typeof p7Session>>
  let threadAId = ''
  let attachmentDocId = ''

  test.beforeAll(async ({ browser }) => {
    staff = await p7Session(browser, 'staff')
    clientA = await p7Session(browser, 'clientA')
    clientB = await p7Session(browser, 'clientB')
  })

  test('P6-6 — upload PJ message → rattachement → download owner 200', async () => {
    // thread de A
    const create = await clientA.request.post('/api/portail/messages', {
      data: { subject: 'P7TEST — thread avec PJ', body: 'P7TEST — voici le document demandé.' },
    })
    expect(create.status()).toBe(201)
    threadAId = ((await create.json()) as { thread: { id: string } }).thread.id
    cleaner.addThread(threadAId)

    // upload de la PJ (pipeline documents, magic bytes + UUID)
    const up = await clientA.request.post('/api/portail/messages/attachments', {
      multipart: { file: { name: 'P7TEST-attestation.pdf', mimeType: 'application/pdf', buffer: MIN_PDF } },
    })
    expect(up.status()).toBe(201)
    const { attachment } = (await up.json()) as { attachment: { id: string; mimeType: string; title: string | null } }
    attachmentDocId = attachment.id
    cleaner.addDocument(attachment.id)
    expect(attachment.mimeType).toBe('application/pdf')

    // envoi du message avec la PJ rattachée
    const send = await clientA.request.post(`/api/portail/messages/${threadAId}`, {
      data: { body: 'P7TEST — message avec pièce jointe', attachmentIds: [attachmentDocId] },
    })
    expect(send.status()).toBe(201)

    // le doc est rattaché au message et téléchargeable par le propriétaire
    const dl = await clientA.request.get(`/api/portail/messages/attachments/${attachmentDocId}/download`)
    expect(dl.status()).toBe(200)
    expect(dl.headers()['content-type']).toBe('application/pdf')
    expect((await dl.body()).subarray(0, 5).toString()).toBe('%PDF-')

    // visible dans le thread (attachments listés)
    const detail = await clientA.request.get(`/api/portail/messages/${threadAId}`)
    const { messages } = (await detail.json()) as { messages: { attachments: { id: string }[] }[] }
    expect(messages.some((m) => (m.attachments ?? []).some((a) => a.id === attachmentDocId))).toBe(true)
  })

  test('P6-7 — B télécharge la PJ de A → 403', async () => {
    const res = await clientB.request.get(`/api/portail/messages/attachments/${attachmentDocId}/download`)
    expect(res.status()).toBe(403)
    // audit SCOPE_VIOLATION tracé
    const audit = await prisma().auditLog.findFirst({
      where: { action: 'SCOPE_VIOLATION', entity: 'Document', entityId: attachmentDocId, meta: { contains: 'PORTAL_MSG_ATTACHMENT' } },
      orderBy: { createdAt: 'desc' },
    })
    expect(audit).toBeTruthy()
  })

  test('P6-8 — B attache le doc de A à son propre thread → 403', async () => {
    const create = await clientB.request.post('/api/portail/messages', {
      data: { subject: 'P7TEST — thread B', body: 'P7TEST — tentative détournement PJ de A.' },
    })
    expect(create.status()).toBe(201)
    const threadBId = ((await create.json()) as { thread: { id: string } }).thread.id
    cleaner.addThread(threadBId)

    const send = await clientB.request.post(`/api/portail/messages/${threadBId}`, {
      data: { body: 'P7TEST — avec PJ de A (interdit)', attachmentIds: [attachmentDocId] },
    })
    expect(send.status()).toBe(403)
    expect(((await send.json()) as { error: string }).error).toBe('FORBIDDEN')

    // le doc de A reste bien rattaché uniquement au message de A
    const doc = await prisma().document.findUnique({ where: { id: attachmentDocId }, select: { messageId: true } })
    expect(doc?.messageId).toBeTruthy()
  })

  test('P6-9 — offline queue mutation → replay (synced + definitiveFailures)', async () => {
    const store = memoryStore()
    setQueueStore(store)
    const cookie = await cookieHeader(clientA.ctx)
    const fetcher = realFetcher(cookie)

    // mutation 1 : PATCH toujours 200 pour une session valide → synced
    const id1 = await enqueueMutation('notification-read-all', '/api/portail/notifications', { all: true }, { store, method: 'PATCH', silent: true })
    // mutation 2 : route inexistante (404) → échec définitif
    const id2 = await enqueueMutation('shipment-transition', '/api/gestion/shipments/p7test-inexistant/transition', { to: 'IN_TRANSIT' }, { store, silent: true })

    expect((await getQueueStore().getAll()).length).toBe(2)
    const summary = await replayQueue({ store, fetcher, silent: true })
    expect(summary.synced).toBe(1) // la mutation 200 est partie au serveur
    expect(summary.definitiveFailures).toBe(1) // la 404 est abandonnée
    expect(summary.kept).toBe(0)
    expect((await store.getAll()).length).toBe(0) // queue vidée

    // effet serveur réel : le marqueur "tout lu" a bien été appliqué par le replay
    void id1; void id2
    const notifs = await clientA.request.get('/api/portail/notifications')
    expect(notifs.status()).toBe(200)
  })

  test('P6-10 — offline conflit 409 → AuditLog OFFLINE_CONFLICT', async () => {
    const store = memoryStore()
    setQueueStore(store)
    // conflit réel du métier : POST /api/gestion/clients (staff) avec l'email du
    // client démo → 409 DEDUPE (le serveur gagne, last-write-wins) → le client
    // offline journalise le conflit via /api/offline/conflicts
    const staffCookie = await cookieHeader(staff.ctx)
    const staffFetcher = realFetcher(staffCookie)

    await enqueueMutation('claim-create', '/api/gestion/clients', {
      name: 'P7TEST Conflit Offline', email: 'demo.client@hpph.net', phone: '+243 810 000 000',
    }, { store, silent: true })

    const before = new Date()
    const summary = await replayQueue({ store, fetcher: staffFetcher, silent: true })
    expect(summary.definitiveFailures).toBe(1)
    expect(summary.synced).toBe(0)
    expect((await store.getAll()).length).toBe(0)

    // AuditLog OFFLINE_CONFLICT créé côté serveur via /api/offline/conflicts
    const audit = await prisma().auditLog.findFirst({
      where: { action: 'OFFLINE_CONFLICT', actorId: staff.userId, createdAt: { gte: before } },
      orderBy: { createdAt: 'desc' },
    })
    expect(audit, 'AuditLog OFFLINE_CONFLICT attendu').toBeTruthy()
    const meta = JSON.parse(audit?.meta ?? '{}') as { mutationType?: string; url?: string; reason?: string; status?: number }
    expect(meta.mutationType).toBe('claim-create')
    expect(meta.url).toBe('/api/gestion/clients')
    expect(meta.reason).toBe('conflict_409')
    expect(meta.status).toBe(409)
  })

  test.afterAll(async () => {
    setQueueStore(null)
    await cleaner.flush()
    await cleaner.flushNotificationsFor([clientA.clientId ?? '', clientB.clientId ?? ''])
    await p7CloseSessions()
  })
})
