/**
 * Tests Phase 8D-1 — Consentement granulaire (D-P8D-1=A).
 * Prérequis : migration phase8D appliquée à db/test-custom.db (UserConsent
 * + 5 colonnes User). Lib testée directement (pattern hpp-mailer).
 * Purge async = fire-and-forget → attente courte (~100 ms) avant assertions.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { HttpError } from '@/lib/hpp-errors'
import {
  CONSENT_TYPES,
  CONSENT_VERSION,
  CONSENT_TEXT_FALLBACK,
  isConsentType,
  hasConsent,
  getUserConsents,
  grantConsent,
  revokeConsent,
  acceptAllConsents,
  refuseAllConsents,
  purgeConsentData,
  purgeExpiredConsents,
  getConsentText,
} from '@/lib/hpp-consent'

const PURGE_WAIT_MS = 120
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

let userId: string

beforeEach(async () => {
  await cleanupDb()
  const u = await db.user.create({
    data: { email: 'consent-8d@hpph.net', passwordHash: 'x', name: 'Test Consent 8D', role: 'CLIENT' },
  })
  userId = u.id
})

describe('8D-1 isConsentType', () => {
  it('accepte les 4 finalités', () => {
    expect(CONSENT_TYPES).toEqual(['DEVICE_INFO', 'GEOLOCATION', 'WHATSAPP', 'ANALYTICS'])
    for (const t of CONSENT_TYPES) expect(isConsentType(t)).toBe(true)
  })
  it('rejette un type inconnu', () => {
    expect(isConsentType('PII_FREE')).toBe(false)
    expect(isConsentType(undefined)).toBe(false)
    expect(isConsentType(42)).toBe(false)
  })
})

describe('8D-1 getUserConsents (défaut : jamais pré-coché)', () => {
  it('retourne 4 finalités non décidées sans ligne pré-existante', async () => {
    const rows = await getUserConsents(userId)
    expect(rows).toHaveLength(4)
    for (const r of rows) {
      expect(r.granted).toBe(false)
      expect(r.decided).toBe(false)
      expect(r.revokedAt).toBeNull()
    }
  })
})

describe('8D-1 hasConsent (décision lue côté serveur uniquement)', () => {
  it('false par défaut, true après grant, false après revoke', async () => {
    expect(await hasConsent(userId, 'DEVICE_INFO')).toBe(false)
    await grantConsent(userId, 'DEVICE_INFO')
    expect(await hasConsent(userId, 'DEVICE_INFO')).toBe(true)
    await revokeConsent(userId, 'DEVICE_INFO')
    expect(await hasConsent(userId, 'DEVICE_INFO')).toBe(false)
  })
})

describe('8D-1 grantConsent (upsert idempotent)', () => {
  it('crée une ligne granted=true versionnée', async () => {
    const s = await grantConsent(userId, 'WHATSAPP', { ip: '1.2.3.4', userAgent: 'test-ua' })
    expect(s.granted).toBe(true)
    expect(s.version).toBe(CONSENT_VERSION)
    expect(s.revokedAt).toBeNull()
    const row = await db.userConsent.findUnique({
      where: { userId_consentType: { userId, consentType: 'WHATSAPP' } },
    })
    expect(row?.ipAddress).toBe('1.2.3.4')
    expect(row?.userAgent).toBe('test-ua')
  })
  it('grant ×2 → toujours 1 ligne (unique [userId, consentType])', async () => {
    await grantConsent(userId, 'GEOLOCATION')
    await grantConsent(userId, 'GEOLOCATION')
    const rows = await db.userConsent.findMany({ where: { userId, consentType: 'GEOLOCATION' } })
    expect(rows).toHaveLength(1)
    expect(rows[0].granted).toBe(true)
  })
})

describe('8D-1 acceptAllConsents', () => {
  it('les 4 finalités granted=true en une transaction', async () => {
    const rows = await acceptAllConsents(userId)
    expect(rows).toHaveLength(4)
    for (const r of rows) {
      expect(r.granted).toBe(true)
      expect(r.revokedAt).toBeNull()
    }
    const count = await db.userConsent.count({ where: { userId, granted: true } })
    expect(count).toBe(4)
  })
  it('réactive aussi les finalités précédemment révoquées (revokedAt effacé)', async () => {
    await grantConsent(userId, 'WHATSAPP')
    await revokeConsent(userId, 'WHATSAPP')
    await acceptAllConsents(userId)
    const row = await db.userConsent.findUnique({ where: { userId_consentType: { userId, consentType: 'WHATSAPP' } } })
    expect(row?.granted).toBe(true)
    expect(row?.revokedAt).toBeNull()
  })
})

describe('8D-1 revokeConsent → purge des données concernées', () => {
  it('WHATSAPP : whatsappNumber purgé + purgedAt posé (async)', async () => {
    await db.user.update({ where: { id: userId }, data: { whatsappNumber: '+243900000001' } })
    await grantConsent(userId, 'WHATSAPP')
    const s = await revokeConsent(userId, 'WHATSAPP')
    expect(s.granted).toBe(false)
    expect(s.revokedAt).not.toBeNull()
    await sleep(PURGE_WAIT_MS)
    const u = await db.user.findUnique({ where: { id: userId } })
    expect(u?.whatsappNumber).toBeNull()
    const row = await db.userConsent.findUnique({ where: { userId_consentType: { userId, consentType: 'WHATSAPP' } } })
    expect(row?.purgedAt).not.toBeNull()
  })
  it('DEVICE_INFO : deviceModel + deviceOs + lastKnownIp purgés', async () => {
    await db.user.update({
      where: { id: userId },
      data: { deviceModel: 'iPhone 15', deviceOs: 'iOS 18.1', lastKnownIp: '41.243.5.6' },
    })
    await grantConsent(userId, 'DEVICE_INFO')
    await revokeConsent(userId, 'DEVICE_INFO')
    await sleep(PURGE_WAIT_MS)
    const u = await db.user.findUnique({ where: { id: userId } })
    expect(u?.deviceModel).toBeNull()
    expect(u?.deviceOs).toBeNull()
    expect(u?.lastKnownIp).toBeNull()
    expect(u?.whatsappNumber).toBeNull() // jamais collecté (refus WHATSAPP implicite)
  })
  it('GEOLOCATION : lastKnownLocation purgé', async () => {
    await db.user.update({
      where: { id: userId },
      data: { lastKnownLocation: JSON.stringify({ lat: -4.4419, lng: 15.2663, accuracy: 25, at: new Date().toISOString() }) },
    })
    await grantConsent(userId, 'GEOLOCATION')
    await revokeConsent(userId, 'GEOLOCATION')
    await sleep(PURGE_WAIT_MS)
    const u = await db.user.findUnique({ where: { id: userId } })
    expect(u?.lastKnownLocation).toBeNull()
  })
  it('sans consentement existant → HttpError 404 CONSENT_NOT_FOUND', async () => {
    try {
      await revokeConsent(userId, 'ANALYTICS')
      expect.unreachable('revoke sans ligne doit lever')
    } catch (e) {
      expect(e).toBeInstanceOf(HttpError)
      const h = e as HttpError
      expect(h.status).toBe(404)
      expect(h.code).toBe('CONSENT_NOT_FOUND')
    }
  })
  it('purge directement via purgeConsentData (idempotent — purgedAt déjà posé)', async () => {
    await db.user.update({ where: { id: userId }, data: { whatsappNumber: '+243900000002' } })
    const n = await purgeConsentData(userId, ['WHATSAPP'])
    expect(n).toBe(1)
    const u = await db.user.findUnique({ where: { id: userId } })
    expect(u?.whatsappNumber).toBeNull()
  })
})

describe('8D-1 refuseAllConsents (preuve de refus horodatée)', () => {
  it('4 lignes granted=false + revokedAt + purge des données déjà collectées', async () => {
    await db.user.update({ where: { id: userId }, data: { deviceModel: 'Pixel 8', whatsappNumber: '+243900000003' } })
    await grantConsent(userId, 'WHATSAPP')
    const rows = await refuseAllConsents(userId)
    expect(rows).toHaveLength(4)
    for (const r of rows) {
      expect(r.granted).toBe(false)
      expect(r.revokedAt).not.toBeNull()
      expect(r.decided).toBe(true)
    }
    await sleep(PURGE_WAIT_MS)
    const u = await db.user.findUnique({ where: { id: userId } })
    expect(u?.whatsappNumber).toBeNull()
    expect(u?.deviceModel).toBeNull() // DEVICE_INFO refusé → purge aussi
  })
})

describe('8D-1 re-consentement après révocation', () => {
  it('re-grant efface revokedAt + hasConsent true', async () => {
    await grantConsent(userId, 'GEOLOCATION')
    await revokeConsent(userId, 'GEOLOCATION')
    await grantConsent(userId, 'GEOLOCATION')
    const row = await db.userConsent.findUnique({ where: { userId_consentType: { userId, consentType: 'GEOLOCATION' } } })
    expect(row?.granted).toBe(true)
    expect(row?.revokedAt).toBeNull()
    expect(await hasConsent(userId, 'GEOLOCATION')).toBe(true)
  })
})

describe('8D-1 purgeExpiredConsents (filet cron daily — INC-12 préservé)', () => {
  it('purge les révocations non purgées puis 0 au 2e passage', async () => {
    await db.user.update({ where: { id: userId }, data: { whatsappNumber: '+243900000004' } })
    // Ligne révoquée SANS purge (simule purge async manquée)
    await db.userConsent.create({
      data: { userId, consentType: 'WHATSAPP', granted: false, revokedAt: new Date(), version: CONSENT_VERSION },
    })
    const n = await purgeExpiredConsents()
    expect(n).toBe(1)
    const u = await db.user.findUnique({ where: { id: userId } })
    expect(u?.whatsappNumber).toBeNull()
    const row = await db.userConsent.findUnique({ where: { userId_consentType: { userId, consentType: 'WHATSAPP' } } })
    expect(row?.purgedAt).not.toBeNull()
    const n2 = await purgeExpiredConsents()
    expect(n2).toBe(0)
  })
  it('0 sans révocation en attente', async () => {
    expect(await purgeExpiredConsents()).toBe(0)
  })
})

describe('8D-1 getConsentText', () => {
  it('fallback constant sans CompanyConfig', async () => {
    expect(await getConsentText()).toBe(CONSENT_TEXT_FALLBACK)
  })
  it('override CompanyConfig consent_text_version_1', async () => {
    await db.companyConfig.create({
      data: { key: 'consent_text_version_1', value: 'Texte personnalisé HPP v1', type: 'TEXT', category: 'LEGAL', label: 'Texte de consentement' },
    })
    expect(await getConsentText()).toBe('Texte personnalisé HPP v1')
  })
})

describe('8D-1 audit sans PII (§7 8D)', () => {
  it('CONSENT_GRANTED / CONSENT_REVOKED / CONSENT_DATA_PURGED tracés, meta sans valeur de données', async () => {
    await db.user.update({ where: { id: userId }, data: { whatsappNumber: '+243900000005' } })
    await grantConsent(userId, 'WHATSAPP')
    await revokeConsent(userId, 'WHATSAPP')
    await sleep(PURGE_WAIT_MS)
    const logs = await db.auditLog.findMany({ where: { entity: 'UserConsent' }, orderBy: { createdAt: 'asc' } })
    const actions = logs.map((l) => l.action)
    expect(actions).toContain('CONSENT_GRANTED')
    expect(actions).toContain('CONSENT_REVOKED')
    expect(actions).toContain('CONSENT_DATA_PURGED')
    // Aucune valeur PII dans les metas (ni numéro, ni contenu)
    for (const l of logs) {
      expect(l.meta ?? '').not.toContain('+243')
    }
  })
})
