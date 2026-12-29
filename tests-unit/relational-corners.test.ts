/**
 * Phase 7.8 — complément coverage services relationnels :
 * - hpp-claim-service : rattachement facture d'un autre client → 403, réclamation
 *   ouverte par le staff → notification directe au client, thread rattaché.
 * - hpp-timeline : événements QUOTE_REQUEST, ORDER et MESSAGE (fil de messages).
 * - hpp-webauthn : excludeCredentials (clés existantes), attestation/assertion
 *   malformées → 401 + audit (catchs anti-500).
 * - hpp-webauthn-client : erreur générique registerBiometric (sans name connue).
 * - hpp-push-client : pushSupported résilient (window qui lève).
 * DB dédiée db/test-custom.db — @simplewebauthn/server mocké (crypto réelle testée sur device).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const swa = vi.hoisted(() => ({
  generateRegistrationOptions: vi.fn(),
  verifyRegistrationResponse: vi.fn(),
  generateAuthenticationOptions: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
}))
vi.mock('@simplewebauthn/server', () => swa)

const swb = vi.hoisted(() => ({
  startRegistration: vi.fn(),
  startAuthentication: vi.fn(),
}))
vi.mock('@simplewebauthn/browser', () => swb)

import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { createClaim, transitionClaim } from '@/lib/hpp-claim-service'
import { getClientTimeline } from '@/lib/hpp-timeline'
import { generateRegisterOptions, verifyRegistration, verifyLogin } from '@/lib/hpp-webauthn'
import { registerBiometric } from '@/lib/hpp-webauthn-client'
import { pushSupported } from '@/lib/hpp-push-client'

let staff: { id: string }
let clientA: { id: string }
let clientB: { id: string }

beforeEach(async () => {
  await cleanupDb()
  staff = await db.user.create({ data: { email: 'rel78-staff@test.hpp', passwordHash: 'x', name: 'Staff Rel 78', role: 'ADMIN' } })
  clientA = await db.client.create({ data: { name: 'Client Rel A', email: 'rela78@test.cd', status: 'ACTIVE' } })
  clientB = await db.client.create({ data: { name: 'Client Rel B', email: 'relb78@test.cd', status: 'ACTIVE' } })
})

afterEach(() => {
  swa.generateRegistrationOptions.mockReset()
  swa.verifyRegistrationResponse.mockReset()
  swa.generateAuthenticationOptions.mockReset()
  swa.verifyAuthenticationResponse.mockReset()
  swb.startRegistration.mockReset()
  swb.startAuthentication.mockReset()
  vi.restoreAllMocks()
})

describe('hpp-claim-service — isolation + notifications (Phase 7.8)', () => {
  const BASE = { subject: 'Colis endommagé', description: 'Le carton est arrivé ouvert et abîmé.' }

  it('invoiceId hors périmètre (facture d\u2019un autre client) → 403 FORBIDDEN', async () => {
    const inv = await db.invoice.create({
      data: { clientId: clientB.id, status: 'ISSUED', subtotal: 10, total: 10, createdBy: staff.id, lines: { create: [{ description: 'L', quantity: 1, unitPrice: 10, total: 10, position: 0 }] } },
    })
    await expect(
      createClaim({ ...BASE, clientId: clientA.id, invoiceId: inv.id, createdBy: staff.id, actorRole: 'STAFF' }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
    expect(await db.claim.count()).toBe(0)
  })

  it('facture liée valide : réclamation créée + thread rattaché + notification directe au client (staff → client)', async () => {
    const inv = await db.invoice.create({
      data: { clientId: clientA.id, status: 'ISSUED', subtotal: 10, total: 10, createdBy: staff.id, lines: { create: [{ description: 'L', quantity: 1, unitPrice: 10, total: 10, position: 0 }] } },
    })
    const claim = await createClaim({ ...BASE, clientId: clientA.id, invoiceId: inv.id, type: 'BILLING', createdBy: staff.id, actorRole: 'STAFF' })
    expect(claim.reference).toMatch(/^REC-\d{4}-\d{4}$/)
    expect(claim.invoiceId).toBe(inv.id)
    expect(claim.threads).toHaveLength(1)
    // branche staff : notify direct au client (IN_APP), pas de notifyStaff
    await new Promise((r) => setTimeout(r, 30))
    const notifs = await db.notification.findMany({ where: { type: 'CLAIM_NEW', clientId: clientA.id } })
    expect(notifs.length).toBeGreaterThanOrEqual(1)
    const staffNotifs = await db.notification.findMany({ where: { type: 'CLAIM_NEW', userId: { not: null } } })
    expect(staffNotifs).toHaveLength(0)
    // audit CREATE
    const audits = await db.auditLog.findMany({ where: { entity: 'Claim', entityId: claim.id, action: 'CREATE' } })
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0].meta!)).toMatchObject({ reference: claim.reference, type: 'BILLING' })
  })

  it('transition avec résolution → message de traçabilité dans le thread rattaché', async () => {
    const claim = await createClaim({ ...BASE, clientId: clientA.id, createdBy: staff.id, actorRole: 'STAFF' })
    await transitionClaim(claim.id, 'RESOLVED', { resolution: 'Colis remplacé sous 48 h', actorId: staff.id, actorRole: 'ADMIN' })
    const thread = await db.messageThread.findFirstOrThrow({ where: { claimId: claim.id } })
    const msgs = await db.message.findMany({ where: { threadId: thread.id } })
    expect(msgs).toHaveLength(1)
    expect(msgs[0].body).toBe('[Statut : RESOLVED] Colis remplacé sous 48 h')
    expect(msgs[0].senderRole).toBe('STAFF')
    const updated = await db.claim.findUniqueOrThrow({ where: { id: claim.id } })
    expect(updated.resolvedBy).toBe(staff.id)
    expect(updated.resolvedAt).not.toBeNull()
    expect(thread.unreadByClient).toBe(1)
  })
})

describe('hpp-timeline — sources restantes (Phase 7.8)', () => {
  it('QUOTE_REQUEST converti, ORDER et fil de messages apparaissent dans la timeline', async () => {
    const t0 = new Date(2026, 4, 1, 8, 0)
    const t1 = new Date(2026, 4, 2, 8, 0)
    const t2 = new Date(2026, 4, 3, 8, 0)

    await db.quoteRequest.create({
      data: { reference: 'HPP-2026-9001', name: 'Prospect QR', contact: '+243...', service: 'Fret aérien', status: 'CONVERTED', convertedClientId: clientA.id, convertedAt: t0, createdAt: t0 },
    })
    const order = await db.order.create({
      data: { number: 'CMD-2026-9001', clientId: clientA.id, status: 'CONFIRMED', total: 900, createdBy: staff.id, createdAt: t1 },
    })
    await db.messageThread.create({
      data: { clientId: clientA.id, subject: 'Suivi commande CMD-2026-9001', createdBy: staff.id, createdAt: t2, lastMessageAt: t2 },
    })

    const events = await getClientTimeline(clientA.id)
    const kinds = events.map((e) => e.kind)
    expect(kinds).toContain('QUOTE_REQUEST')
    expect(kinds).toContain('ORDER')
    expect(kinds).toContain('MESSAGE')

    const qr = events.find((e) => e.kind === 'QUOTE_REQUEST')!
    expect(qr.id).toMatch(/^qr:/)
    expect(qr.description).toContain('Fret aérien')
    const ord = events.find((e) => e.kind === 'ORDER')!
    expect(ord.title).toContain('CMD-2026-9001')
    expect(ord.description).toContain('900 USD')
    const msg = events.find((e) => e.kind === 'MESSAGE')!
    expect(msg.title).toContain('Suivi commande CMD-2026-9001')

    // commande non liée → absente
    await db.order.create({ data: { number: 'CMD-2026-9002', clientId: clientB.id, total: 1, createdBy: staff.id } })
    const eventsA = await getClientTimeline(clientA.id)
    expect(eventsA.some((e) => e.kind === 'ORDER' && e.title.includes('CMD-2026-9002'))).toBe(false)
    void order
  })

  it('fil sans sujet → titre générique (branche subject null)', async () => {
    await db.messageThread.create({ data: { clientId: clientA.id, subject: null, createdBy: staff.id } })
    const events = await getClientTimeline(clientA.id)
    const msg = events.find((e) => e.kind === 'MESSAGE')!
    expect(msg.title).toBe('Fil de messages')
  })
})

describe('hpp-webauthn — défenses anti-500 (Phase 7.8)', () => {
  let clientUserId = ''

  beforeEach(async () => {
    const u = await db.user.create({
      data: { email: 'bio78@test.hpp', passwordHash: 'x', name: 'Bio 78', role: 'CLIENT', clientId: clientA.id },
    })
    clientUserId = u.id
  })

  it('generateRegisterOptions : credential existant → excludeCredentials + transports parsés', async () => {
    await db.webAuthnCredential.create({
      data: { userId: clientUserId, credentialId: 'cred-78-existing', publicKey: 'pk', counter: 3, transports: 'internal,hybrid' },
    })
    swa.generateRegistrationOptions.mockImplementation(async (args: { excludeCredentials?: { id: string; transports?: unknown }[] }) => ({
      rpID: 'hpph.net',
      challenge: 'lib-challenge-78',
      excludeCredentials: args.excludeCredentials ?? [],
    }))
    const options = await generateRegisterOptions({ id: clientUserId, email: 'bio78@test.hpp' })
    expect(options.excludeCredentials).toEqual([
      { id: 'cred-78-existing', transports: ['internal', 'hybrid'] },
    ])
  })

  it('attestation malformée (lib lève) → 401 WEBAUTHN_VERIFY_FAILED (jamais 500)', async () => {
    swa.verifyRegistrationResponse.mockRejectedValue(new Error('malformed attestation'))
    await expect(verifyRegistration({ id: 'x' } as never, 'challenge-78')).rejects.toMatchObject({
      status: 401,
      code: 'WEBAUTHN_VERIFY_FAILED',
    })
  })

  it('assertion malformée (lib lève) → 401 + audit WEBAUTHN_LOGIN_FAILED reason=malformed', async () => {
    const cred = await db.webAuthnCredential.create({
      data: { userId: clientUserId, credentialId: 'cred-78-login', publicKey: 'pk', counter: 10, transports: 'internal' },
    })
    swa.verifyAuthenticationResponse.mockRejectedValue(new Error('malformed assertion'))
    await expect(verifyLogin(clientUserId, { id: 'cred-78-login' } as never, 'challenge-78')).rejects.toMatchObject({
      status: 401,
      code: 'WEBAUTHN_VERIFY_FAILED',
    })
    const audits = await db.auditLog.findMany({ where: { action: 'WEBAUTHN_LOGIN_FAILED', entityId: cred.id } })
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0].meta!)).toMatchObject({ reason: 'malformed' })
  })
})

describe('hpp-webauthn-client / hpp-push-client — branches navigateur (Phase 7.8)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    delete (globalThis as { window?: unknown }).window
    delete (globalThis as { navigator?: unknown }).navigator
  })

  it('registerBiometric : erreur inattendue sans name connue → message brut', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ challenge: 'c' }), { status: 200 })))
    swb.startRegistration.mockRejectedValueOnce(new Error('crypto indisponible'))
    const r = await registerBiometric()
    expect(r).toEqual({ ok: false, error: 'crypto indisponible' })
  })

  it('registerBiometric : erreur sans message → fallback "Erreur biométrique"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })))
    swb.startRegistration.mockRejectedValueOnce({ name: 'UnknownError' })
    const r = await registerBiometric()
    expect(r).toEqual({ ok: false, error: 'Erreur biométrique' })
  })

  it('pushSupported : accès window qui lève → false (jamais de crash)', () => {
    Object.defineProperty(globalThis, 'window', {
      get() {
        throw new Error('accès interdit')
      },
      configurable: true,
    })
    expect(pushSupported()).toBe(false)
  })

  it('pushSupported : navigator sans serviceWorker → false', () => {
    Object.defineProperty(globalThis, 'window', { value: {}, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true })
    expect(pushSupported()).toBe(false)
  })
})
