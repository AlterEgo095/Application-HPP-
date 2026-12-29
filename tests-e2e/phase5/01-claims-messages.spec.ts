/**
 * Phase 5 — communication client↔staff (scénarios 1-5).
 * P5-1 réclamation A → visible staff → réponse staff → visible par A
 * P5-2 thread message A → réponse staff → SSE temps réel reçoit le message
 * P5-3 notification lue → badge unread décrémenté
 * P5-4 isolation messages A↔B → 403
 * P5-5 isolation claims A↔B → 403
 */
import { test, expect } from '@playwright/test'
import { p7Session, p7CloseSessions, p7CreateShipment, P7Cleaner, BASE, prisma } from '../p7/helpers'

const cleaner = new P7Cleaner()

/** Construit un header Cookie depuis les cookies de session Playwright. */
async function cookieHeader(ctx: Awaited<ReturnType<typeof p7Session>>['ctx']): Promise<string> {
  const cookies = await ctx.cookies(BASE)
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ')
}

/** Lit un flux SSE jusqu'au prédicat ou timeout — retourne les chunks reçus. */
async function readSseUntil(url: string, cookie: string, predicate: (chunk: string) => boolean, timeoutMs: number): Promise<string> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let raw = ''
  try {
    const res = await fetch(`${BASE}${url}`, {
      headers: { cookie, accept: 'text/event-stream' },
      signal: ctrl.signal,
    })
    expect(res.status, 'le flux SSE doit répondre 200').toBe(200)
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      raw += decoder.decode(value, { stream: true })
      if (predicate(raw)) break
    }
  } finally {
    clearTimeout(timer)
    ctrl.abort()
  }
  return raw
}

test.describe.serial('Phase 5 — communication', () => {
  let staff: Awaited<ReturnType<typeof p7Session>>
  let clientA: Awaited<ReturnType<typeof p7Session>>
  let clientB: Awaited<ReturnType<typeof p7Session>>
  let clientAId = ''
  let clientAUserId = ''
  let claimId = ''
  let threadId = ''

  test.beforeAll(async ({ browser }) => {
    staff = await p7Session(browser, 'staff')
    clientA = await p7Session(browser, 'clientA')
    clientB = await p7Session(browser, 'clientB')
    clientAId = clientA.clientId!
    clientAUserId = clientA.userId
  })

  test('P5-1 — réclamation : création client → visibilité staff → réponse → lecture client', async () => {
    // un shipment de A pour rattacher la réclamation
    const sh = await p7CreateShipment(staff.request, clientAId)
    cleaner.addShipment(sh.id)

    const create = await clientA.request.post('/api/portail/claims', {
      data: { subject: 'P7TEST — colis endommagé', description: 'P7TEST : deux cartons abîmés à la réception à Kinshasa.', type: 'DAMAGE', shipmentId: sh.id },
    })
    expect(create.status()).toBe(201)
    const { claim } = (await create.json()) as { claim: { id: string; reference: string; status: string } }
    claimId = claim.id
    cleaner.addClaim(claim.id)
    expect(claim.reference).toMatch(/^REC-\d{4}-\d{4}$/)

    // La réclamation crée un thread lié (m2m Claim.threads) — tracké pour le cleanup
    // (Claim.deleteMany ne cascade PAS sur les threads : sinon fuite de données P7TEST).
    const full = await prisma().claim.findUnique({ where: { id: claim.id }, include: { threads: { select: { id: true } } } })
    for (const t of full?.threads ?? []) cleaner.addThread(t.id)

    // staff la voit dans sa liste
    const staffList = await staff.request.get('/api/gestion/claims?status=OPEN')
    expect(staffList.status()).toBe(200)
    const staffBody = (await staffList.json()) as { items: { id: string }[]; claims?: { id: string }[] }
    const staffItems = staffBody.items ?? staffBody.claims ?? []
    expect(staffItems.some((c) => c.id === claimId)).toBe(true)

    // staff répond dans le thread de la réclamation
    const reply = await staff.request.post(`/api/gestion/claims/${claimId}/message`, {
      data: { body: 'P7TEST — réponse staff : un remplacement est expédié cette semaine.' },
    })
    expect(reply.status()).toBe(201)

    // le client voit la réponse + le statut ouvert
    const detail = await clientA.request.get(`/api/portail/claims/${claimId}`)
    expect(detail.status()).toBe(200)
    const { claim: own, messages } = (await detail.json()) as { claim: { status: string }; messages: { senderRole: string; body: string }[] }
    expect(own.status).toBe('OPEN')
    expect(messages.some((m) => m.senderRole !== 'CLIENT' && m.body.includes('remplacement'))).toBe(true)
  })

  test('P5-2 — thread message : réponse staff reçue + SSE temps réel', async () => {
    const create = await clientA.request.post('/api/portail/messages', {
      data: { subject: 'P7TEST — question douane', body: 'P7TEST : quels documents pour le dédouanement ?' },
    })
    expect(create.status()).toBe(201)
    const { thread } = (await create.json()) as { thread: { id: string } }
    threadId = thread.id
    cleaner.addThread(threadId)

    // staff répond
    const reply = await staff.request.post(`/api/gestion/messages/${threadId}`, {
      data: { body: 'P7TEST — il faut la facture commerciale et le BL.' },
    })
    expect(reply.status()).toBe(201)

    // le client récupère la réponse (API list)
    const threadDetail = await clientA.request.get(`/api/portail/messages/${threadId}`)
    expect(threadDetail.status()).toBe(200)
    const { messages } = (await threadDetail.json()) as { messages: { senderRole: string; body: string }[] }
    expect(messages.some((m) => m.senderRole !== 'CLIENT' && m.body.includes('BL'))).toBe(true)

    // SSE temps réel : le flux reçoit 'event: open' puis pousse le message suivant
    const cookie = await cookieHeader(clientA.ctx)
    const ssePromise = readSseUntil(
      `/api/portail/messages/${threadId}/stream`,
      cookie,
      (raw) => raw.includes('event: message') && raw.includes('P7TEST — message SSE'),
      15000,
    )
    // on laisse le stream s'ouvrir puis on poste via staff
    await new Promise((r) => setTimeout(r, 1200))
    const push = await staff.request.post(`/api/gestion/messages/${threadId}`, {
      data: { body: 'P7TEST — message SSE temps réel' },
    })
    expect(push.status()).toBe(201)
    const stream = await ssePromise
    expect(stream).toContain('event: open')
    expect(stream).toContain('event: message')
    expect(stream).toContain('P7TEST — message SSE')
  })

  test('P5-3 — notification lue → badge unread décrémenté', async () => {
    const before = await clientA.request.get('/api/portail/notifications')
    expect(before.status()).toBe(200)
    const beforeBody = (await before.json()) as { items: { id: string; readAt: string | null }[]; unread: number }

    // s'assurer d'au moins un unread : le staff envoie un message → MESSAGE_NEW
    const staffReply = await staff.request.post(`/api/gestion/messages/${threadId}`, {
      data: { body: 'P7TEST — pour générer une notification in-app' },
    })
    expect(staffReply.status()).toBe(201)
    await new Promise((r) => setTimeout(r, 300))

    const mid = await clientA.request.get('/api/portail/notifications')
    const midBody = (await mid.json()) as { items: { id: string; readAt: string | null }[]; unread: number }
    expect(midBody.unread).toBeGreaterThanOrEqual(beforeBody.unread)
    expect(midBody.unread).toBeGreaterThanOrEqual(1)

    const target = midBody.items.find((n) => !n.readAt)!
    const patch = await clientA.request.patch('/api/portail/notifications', { data: { id: target.id } })
    expect(patch.status()).toBe(200)

    const after = await clientA.request.get('/api/portail/notifications')
    const afterBody = (await after.json()) as { items: { id: string; readAt: string | null }[]; unread: number }
    expect(afterBody.unread).toBe(midBody.unread - 1) // badge décrémenté
    expect(afterBody.items.find((n) => n.id === target.id)?.readAt).toBeTruthy()

    void clientAUserId // le userId sert au cleanup global ci-dessous
  })

  test('P5-4 — isolation messages A↔B → 403', async () => {
    // B tente de lire le thread de A
    const read = await clientB.request.get(`/api/portail/messages/${threadId}`)
    expect(read.status()).toBe(403)
    // B tente de répondre dans le thread de A
    const write = await clientB.request.post(`/api/portail/messages/${threadId}`, { data: { body: 'P7TEST — intrusion B' } })
    expect(write.status()).toBe(403)
    // le thread n'apparaît pas dans la liste de B
    const listB = await (await clientB.request.get('/api/portail/messages')).text()
    expect(listB.includes(threadId)).toBe(false)
  })

  test('P5-5 — isolation claims A↔B → 403', async () => {
    const read = await clientB.request.get(`/api/portail/claims/${claimId}`)
    expect(read.status()).toBe(403)
    const write = await clientB.request.post(`/api/portail/claims/${claimId}/message`, { data: { body: 'P7TEST — intrusion B' } })
    expect(write.status()).toBe(403)
    const listB = await (await clientB.request.get('/api/portail/claims')).text()
    expect(listB.includes(claimId)).toBe(false)
  })

  test.afterAll(async () => {
    await cleaner.flush()
    await cleaner.flushNotificationsFor([clientAId, clientB.clientId ?? ''])
    await p7CloseSessions()
  })
})
