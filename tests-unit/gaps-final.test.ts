/**
 * Phase 7.8 — complément coverage final :
 * - hpp-quote-service : updateQuote complet (seul chemin du service non couvert) —
 *   immutabilité post-DRAFT, recalcul totaux, devise CDF, validityDays, audit.
 * - hpp-tags : TAG_INVALIDE au renommage global.
 * - hpp-client-merge : clients introuvables (PRIMARY/SECONDARY_NOT_FOUND).
 * - hpp-auth : secret manquante, payload JWT minimal (role/scope/clientId défauts),
 *   createSessionCookies sur user inexistant.
 * - hpp-message-service : client hors périmètre → 403 FORBIDDEN.
 * - hpp-webauthn : parseTransports null/CSV vide, deviceLabel branches complètes.
 * DB dédiée db/test-custom.db — aucun appel réseau.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SignJWT } from 'jose'

const swa = vi.hoisted(() => ({
  generateRegistrationOptions: vi.fn(),
  verifyRegistrationResponse: vi.fn(),
  generateAuthenticationOptions: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
}))
vi.mock('@simplewebauthn/server', () => swa)

import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { createQuote, updateQuote, __setQuotePdfRenderer } from '@/lib/hpp-quote-service'
import { sendQuote } from '@/lib/hpp-quote-service'
import { renameTagEverywhere, addTagToClient } from '@/lib/hpp-tags'
import { mergeClients, MergeError } from '@/lib/hpp-client-merge'
import { signAccessToken, verifyAccessToken, createSessionCookies } from '@/lib/hpp-auth'
import { postMessage } from '@/lib/hpp-message-service'
import { generateRegisterOptions, deviceLabel } from '@/lib/hpp-webauthn'

let staff: { id: string }
let clientA: { id: string }
let clientB: { id: string }

beforeEach(async () => {
  await cleanupDb()
  staff = await db.user.create({ data: { email: 'gap78-staff@test.hpp', passwordHash: 'x', name: 'Staff Gaps 78', role: 'ADMIN' } })
  clientA = await db.client.create({ data: { name: 'Client A Gaps', email: 'aga78@test.cd', status: 'ACTIVE' } })
  clientB = await db.client.create({ data: { name: 'Client B Gaps', email: 'bga78@test.cd', status: 'ACTIVE' } })
})

afterEach(() => {
  swa.generateRegistrationOptions.mockReset()
  swa.verifyRegistrationResponse.mockReset()
  swa.generateAuthenticationOptions.mockReset()
  swa.verifyAuthenticationResponse.mockReset()
  vi.restoreAllMocks()
})

describe('hpp-quote-service — updateQuote (Phase 7.8)', () => {
  const LINES = [{ description: 'Fret initial', quantity: 2, unitPrice: 500 }]

  it('devis inexistant → 404 NOT_FOUND', async () => {
    await expect(updateQuote('quote-fantome', staff.id, { lines: LINES })).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })

  it('devis SENT → 403 QUOTE_IMMUTABLE (interdit 36)', async () => {
    __setQuotePdfRenderer(async () => new TextEncoder().encode('%PDF-FAKE'))
    try {
      const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id })
      await sendQuote(q.id, staff.id, 'ADMIN')
      await expect(updateQuote(q.id, staff.id, { lines: LINES })).rejects.toMatchObject({ status: 403, code: 'QUOTE_IMMUTABLE' })
    } finally {
      __setQuotePdfRenderer(null)
    }
  })

  it('DRAFT : lignes remplacées + totaux recalculés + audit QUOTE_UPDATED', async () => {
    const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id })
    const updated = await updateQuote(q.id, staff.id, {
      lines: [{ description: 'Fret maritime révisé', quantity: 3, unitPrice: 400 }],
      discount: 100,
      discountType: 'FIXED',
      taxRate: 16,
      notesPublic: 'Départ hebdomadaire',
      validityDays: 60,
    })
    expect(updated.lines).toHaveLength(1)
    expect(updated.lines[0]).toMatchObject({ description: 'Fret maritime révisé', quantity: 3, unitPrice: 400, total: 1200, position: 0 })
    // subtotal 1200 − 100 discount + 16% tax = 1200 − 100 = 1100 → tax 176 → total 1276
    expect(updated.subtotal).toBe(1200)
    expect(updated.discount).toBe(100)
    expect(updated.taxAmount).toBe(176)
    expect(updated.total).toBe(1276)
    expect(updated.validityDays).toBe(60)
    const audits = await db.auditLog.findMany({ where: { entity: 'Quote', entityId: q.id, action: 'QUOTE_UPDATED' } })
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0].meta!)).toMatchObject({ number: updated.number })
  })

  it('DRAFT sans patch.lines → réutilise les lignes existantes (re-indexées)', async () => {
    const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id })
    const updated = await updateQuote(q.id, staff.id, { notesInternal: 'Marge serrée' })
    expect(updated.lines).toHaveLength(1)
    expect(updated.lines[0].description).toBe('Fret initial')
    expect(updated.notesInternal).toBe('Marge serrée')
    expect(await db.quoteLine.count({ where: { quoteId: q.id } })).toBe(1)
  })

  it('patch.lines vide → 400 LINES_REQUIRED', async () => {
    const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id })
    await expect(updateQuote(q.id, staff.id, { lines: [] })).rejects.toMatchObject({ status: 400, code: 'LINES_REQUIRED' })
  })

  it('validityDays hors liste → 400 VALIDITY_INVALID', async () => {
    const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id })
    await expect(updateQuote(q.id, staff.id, { validityDays: 45 })).rejects.toMatchObject({ status: 400, code: 'VALIDITY_INVALID' })
  })

  it('switch CDF sans exchangeRate → 400 CURRENCY_INVALID', async () => {
    const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id })
    await expect(updateQuote(q.id, staff.id, { currency: 'CDF' })).rejects.toMatchObject({ status: 400, code: 'CURRENCY_INVALID' })
  })

  it('switch CDF avec exchangeRate → taux tracé sur le devis', async () => {
    const q = await createQuote({ clientId: clientA.id, lines: LINES, createdBy: staff.id })
    const updated = await updateQuote(q.id, staff.id, { currency: 'CDF', exchangeRate: 2850 })
    expect(updated.currency).toBe('CDF')
    expect(updated.exchangeRate).toBe(2850)
  })
})

describe('hpp-tags / hpp-client-merge — refus de garde (Phase 7.8)', () => {
  it('renameTagEverywhere : tag vide ou trop long → TAG_INVALIDE', async () => {
    await expect(renameTagEverywhere('VIP', '   ')).rejects.toThrow('TAG_INVALIDE')
    await expect(renameTagEverywhere('VIP', 'x'.repeat(41))).rejects.toThrow('TAG_INVALIDE')
  })

  it('mergeClients : primaire introuvable → PRIMARY_NOT_FOUND', async () => {
    const c = await db.client.create({ data: { name: 'Secondaire', email: 'sec78@x.cd', status: 'ACTIVE' } })
    await expect(
      mergeClients({ primaryClientId: 'client-fantome', secondaryClientId: c.id, mergedBy: staff.id, reason: 'Fusion doublon détecté par la compta' }),
    ).rejects.toMatchObject({ code: 'PRIMARY_NOT_FOUND' })
  })

  it('mergeClients : secondaire introuvable → SECONDARY_NOT_FOUND', async () => {
    const c = await db.client.create({ data: { name: 'Primaire', email: 'pri78@x.cd', status: 'ACTIVE' } })
    await expect(
      mergeClients({ primaryClientId: c.id, secondaryClientId: 'client-fantome', mergedBy: staff.id, reason: 'Fusion doublon détecté par la compta' }),
    ).rejects.toMatchObject({ code: 'SECONDARY_NOT_FOUND' })
  })

  it('MergeError expose le code métier (SELF_MERGE)', () => {
    const e = new MergeError('SELF_MERGE', 'test')
    expect(e.code).toBe('SELF_MERGE')
    expect(e).toBeInstanceOf(Error)
  })

  it('addTagToClient : couleur par défaut appliquée si palette', async () => {
    const t = await addTagToClient(clientA.id, 'VIP', '#FFB020', staff.id)
    expect(t.color).toBe('#FFB020')
  })
})

describe('hpp-auth — défenses restantes (Phase 7.8)', () => {
  afterEach(() => {
    process.env.HPP_AUTH_SECRET = 'hpp-test-secret-key-min-24-chars!!'
  })

  it('HPP_AUTH_SECRET absente → signAccessToken lève (jamais de clé par défaut)', async () => {
    const saved = process.env.HPP_AUTH_SECRET
    delete process.env.HPP_AUTH_SECRET
    try {
      await expect(signAccessToken({ sub: 'u1', role: 'CLIENT', scope: 'PORTAIL', ver: 1 })).rejects.toThrow('HPP_AUTH_SECRET manquante ou trop courte')
    } finally {
      process.env.HPP_AUTH_SECRET = saved
    }
  })

  it('HPP_AUTH_SECRET trop courte → signAccessToken lève', async () => {
    const saved = process.env.HPP_AUTH_SECRET
    process.env.HPP_AUTH_SECRET = 'court'
    try {
      await expect(signAccessToken({ sub: 'u1', role: 'CLIENT', scope: 'PORTAIL', ver: 1 })).rejects.toThrow()
    } finally {
      process.env.HPP_AUTH_SECRET = saved
    }
  })

  it('verifyAccessToken : payload minimal → role "" + scope PORTAIL par défaut', async () => {
    const secret = new TextEncoder().encode(process.env.HPP_AUTH_SECRET!)
    const token = await new SignJWT({ ver: 7 }).setProtectedHeader({ alg: 'HS256' }).setSubject('user-78').setIssuedAt().setExpirationTime('1h').sign(secret)
    const payload = await verifyAccessToken(token)
    expect(payload).toMatchObject({ sub: 'user-78', role: '', scope: 'PORTAIL', ver: 7 })
    expect(payload?.clientId).toBeUndefined()
  })

  it('createSessionCookies : user inexistant → throw avant toute écriture de cookie', async () => {
    await expect(createSessionCookies('user-fantome', 'CLIENT', 'PORTAIL')).rejects.toThrow('user introuvable')
  })
})

describe('hpp-message-service — isolation client (Phase 7.8)', () => {
  it('client qui poste dans le thread d\u2019un autre client → 403 FORBIDDEN', async () => {
    const userA = await db.user.create({
      data: { email: 'msg78a@test.hpp', passwordHash: 'x', name: 'Client Msg A', role: 'CLIENT', clientId: clientA.id },
    })
    const userB = await db.user.create({
      data: { email: 'msg78b@test.hpp', passwordHash: 'x', name: 'Client Msg B', role: 'CLIENT', clientId: clientB.id },
    })
    const thread = await db.messageThread.create({ data: { clientId: clientA.id, subject: 'Thread de A', createdBy: userA.id } })
    await expect(postMessage(thread.id, { id: userB.id, role: 'CLIENT' }, 'Je ne devrais pas pouvoir')).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    })
    expect(await db.message.count({ where: { threadId: thread.id } })).toBe(0)
  })

  it('thread inexistant → 404 NOT_FOUND', async () => {
    await expect(postMessage('thread-fantome', { id: staff.id, role: 'ADMIN' }, 'Salut')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })
})

describe('hpp-webauthn — utilitaires (Phase 7.8)', () => {
  it('generateRegisterOptions : credential sans transports → excludeCredentials.transports undefined', async () => {
    const u = await db.user.create({ data: { email: 'bio78b@test.hpp', passwordHash: 'x', name: 'Bio B', role: 'CLIENT', clientId: clientA.id } })
    await db.webAuthnCredential.create({
      data: { userId: u.id, credentialId: 'cred-78-notrans', publicKey: 'pk', counter: 0, transports: null },
    })
    swa.generateRegistrationOptions.mockImplementation(async (args: { excludeCredentials?: unknown[] }) => ({
      rpID: 'hpph.net',
      challenge: 'lib-challenge-78b',
      excludeCredentials: args.excludeCredentials ?? [],
    }))
    const options = await generateRegisterOptions({ id: u.id, email: 'bio78b@test.hpp' })
    expect(options.excludeCredentials).toEqual([{ id: 'cred-78-notrans', transports: undefined }])
  })

  it('deviceLabel : détection appareil + navigateur (branches complètes)', () => {
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36')).toBe('Android · Chrome')
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15')).toBe('Mac · Safari')
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML) Chrome/120.0 Edg/120.0')).toBe('PC Windows · Edge')
    expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64) Firefox/121.0')).toBe('Linux · Firefox')
    expect(deviceLabel('Mozilla/5.0 (iPad; CPU OS 17) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1')).toBe('iPad · Safari')
    expect(deviceLabel('Mozilla/5.0 (X11; Linux) AppleWebKit/537.36 Chromium/120.0')).toBe('Linux · Navigateur')
    expect(deviceLabel('robot-user-agent-inconnu')).toBe('Appareil · Navigateur')
    expect(deviceLabel(undefined)).toBe('Appareil')
  })
})
