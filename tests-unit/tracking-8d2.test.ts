/**
 * Phase 8D-2 — tests tracking conditionnel (hpp-tracking.ts).
 * Couvre : parseur UA in-house, collecte conditionnée au consentement lu côté
 * serveur (no-op silencieux + log TRACKING_SKIPPED_NO_CONSENT sinon), WhatsApp
 * E.164, compteur analytics, transparence RGPD (getCollectedData), purge par
 * finalité (purgeUserData) et effacement total (wipeAllCollectedData).
 */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { grantConsent, type ConsentType } from '@/lib/hpp-consent'
import { HttpError } from '@/lib/hpp-errors'
import {
  collectDeviceInfo,
  collectLocation,
  getCollectedData,
  parseUserAgent,
  purgeUserData,
  setWhatsAppNumber,
  trackSession,
  wipeAllCollectedData,
  WHATSAPP_REGEX,
} from '@/lib/hpp-tracking'
import { cleanupDb } from './cleanup'

let seq = 0

async function mkUser(name = 'Tracking Test', role = 'CLIENT') {
  seq++
  return db.user.create({
    data: {
      email: `t82-${seq}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.hpph.net`,
      passwordHash: 'x-not-used-here',
      name,
      role,
    },
  })
}

async function grant(userId: string, type: ConsentType) {
  await grantConsent(userId, type)
}

const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A.231005.007) AppleWebKit/537.36 Mobile Safari/537.36'
const UA_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
const UA_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15'
const UA_LINUX = 'Mozilla/5.0 (X11; Linux x86_64) Firefox/121.0'

afterEach(async () => {
  vi.restoreAllMocks()
  await cleanupDb()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('parseUserAgent — parseur in-house (0 dépendance)', () => {
  it('iPhone → deviceModel "iPhone" + OS iOS avec version', () => {
    expect(parseUserAgent(UA_IPHONE)).toEqual({ deviceModel: 'iPhone', deviceOs: 'iOS 17.4' })
  })

  it('Android → modèle produit + version OS', () => {
    expect(parseUserAgent(UA_ANDROID)).toEqual({ deviceModel: 'SM-A546B', deviceOs: 'Android 14' })
  })

  it('Windows → PC Windows + Windows 10+', () => {
    expect(parseUserAgent(UA_WINDOWS)).toEqual({ deviceModel: 'PC Windows', deviceOs: 'Windows 10+' })
  })

  it('macOS → Mac + version desktop', () => {
    expect(parseUserAgent(UA_MAC)).toEqual({ deviceModel: 'Mac', deviceOs: 'macOS 10.15.7' })
  })

  it('Linux générique → PC Linux + Linux', () => {
    expect(parseUserAgent(UA_LINUX)).toEqual({ deviceModel: 'PC Linux', deviceOs: 'Linux' })
  })

  it('UA inconnu ou vide → fallback générique par défaut', () => {
    expect(parseUserAgent('SomeWeirdCrawler/2.0 (compatible)')).toEqual({ deviceModel: 'Appareil inconnu', deviceOs: 'OS inconnu' })
    expect(parseUserAgent('')).toEqual({ deviceModel: 'Appareil inconnu', deviceOs: 'OS inconnu' })
    expect(parseUserAgent(null)).toEqual({ deviceModel: 'Appareil inconnu', deviceOs: 'OS inconnu' })
    expect(parseUserAgent(undefined)).toEqual({ deviceModel: 'Appareil inconnu', deviceOs: 'OS inconnu' })
  })
})

describe('collectDeviceInfo — consentement DEVICE_INFO requis', () => {
  it('avec consentement → deviceModel/deviceOs/lastKnownIp écrits sur User', async () => {
    const u = await mkUser()
    await grant(u.id, 'DEVICE_INFO')
    const ok = await collectDeviceInfo(u.id, UA_IPHONE, { ip: '203.0.113.5', actorRole: 'CLIENT' })
    expect(ok).toBe(true)
    const row = await db.user.findUnique({ where: { id: u.id }, select: { deviceModel: true, deviceOs: true, lastKnownIp: true } })
    expect(row).toMatchObject({ deviceModel: 'iPhone', deviceOs: 'iOS 17.4', lastKnownIp: '203.0.113.5' })
    // audit DATA_COLLECTED avec type SEULEMENT (jamais la valeur PII)
    const audit = await db.auditLog.findFirst({ where: { actorId: u.id, action: 'DATA_COLLECTED' } })
    expect(audit?.meta).toContain('DEVICE_INFO')
    expect(audit?.meta).not.toContain('iPhone')
  })

  it('sans consentement → silent no-op (valeurs inchangées) + log TRACKING_SKIPPED_NO_CONSENT', async () => {
    const u = await mkUser()
    await db.user.update({ where: { id: u.id }, data: { deviceModel: 'PRÉ-EXISTANT', deviceOs: 'OS ancien' } })
    const spy = vi.spyOn(console, 'log')
    const ok = await collectDeviceInfo(u.id, UA_IPHONE)
    expect(ok).toBe(false)
    const row = await db.user.findUnique({ where: { id: u.id }, select: { deviceModel: true, deviceOs: true, lastKnownIp: true } })
    expect(row).toMatchObject({ deviceModel: 'PRÉ-EXISTANT', deviceOs: 'OS ancien', lastKnownIp: null })
    expect(spy.mock.calls.some((c) => String(c[0]).includes('TRACKING_SKIPPED_NO_CONSENT DEVICE_INFO'))).toBe(true)
  })
})

describe('collectLocation — consentement GEOLOCATION requis (1 position volontaire)', () => {
  it('avec consentement → lastKnownLocation écrite (JSON lat/lng/accuracy/at)', async () => {
    const u = await mkUser()
    await grant(u.id, 'GEOLOCATION')
    const ok = await collectLocation(u.id, -4.4419, 15.2662, 25)
    expect(ok).toBe(true)
    const row = await db.user.findUnique({ where: { id: u.id }, select: { lastKnownLocation: true } })
    const payload = JSON.parse(row!.lastKnownLocation!) as { lat: number; lng: number; accuracy: number; at: string }
    expect(payload.lat).toBe(-4.4419)
    expect(payload.lng).toBe(15.2662)
    expect(payload.accuracy).toBe(25)
    expect(typeof payload.at).toBe('string')
    expect(Number.isNaN(Date.parse(payload.at))).toBe(false)
  })

  it('sans consentement → no-op + log TRACKING_SKIPPED_NO_CONSENT', async () => {
    const u = await mkUser()
    const spy = vi.spyOn(console, 'log')
    const ok = await collectLocation(u.id, -4.4419, 15.2662, 25)
    expect(ok).toBe(false)
    const row = await db.user.findUnique({ where: { id: u.id }, select: { lastKnownLocation: true } })
    expect(row?.lastKnownLocation).toBeNull()
    expect(spy.mock.calls.some((c) => String(c[0]).includes('TRACKING_SKIPPED_NO_CONSENT GEOLOCATION'))).toBe(true)
  })
})

describe('setWhatsAppNumber — E.164 + consentement WHATSAPP', () => {
  it('format E.164 valide accepté (+243…) et écrit sur User', async () => {
    const u = await mkUser()
    await grant(u.id, 'WHATSAPP')
    expect(WHATSAPP_REGEX.test('+243812345678')).toBe(true)
    const ok = await setWhatsAppNumber(u.id, '+243812345678')
    expect(ok).toBe(true)
    const row = await db.user.findUnique({ where: { id: u.id }, select: { whatsappNumber: true } })
    expect(row?.whatsappNumber).toBe('+243812345678')
  })

  it('numéro invalide rejeté (400 INVALID_WHATSAPP), aucune écriture', async () => {
    const u = await mkUser()
    await grant(u.id, 'WHATSAPP')
    for (const bad of ['abc', '12 34', '007', '++243812', '+24381 234']) {
      expect(WHATSAPP_REGEX.test(bad)).toBe(false)
    }
    const err = await setWhatsAppNumber(u.id, 'abc').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(HttpError)
    expect(err).toMatchObject({ status: 400, code: 'INVALID_WHATSAPP' })
    const row = await db.user.findUnique({ where: { id: u.id }, select: { whatsappNumber: true } })
    expect(row?.whatsappNumber).toBeNull()
  })

  it('sans consentement WHATSAPP → refus explicite 403 CONSENT_REQUIRED (no-op)', async () => {
    const u = await mkUser()
    await expect(setWhatsAppNumber(u.id, '+243812345678')).rejects.toMatchObject({ status: 403, code: 'CONSENT_REQUIRED' })
    const row = await db.user.findUnique({ where: { id: u.id }, select: { whatsappNumber: true } })
    expect(row?.whatsappNumber).toBeNull()
  })
})

describe('trackSession — compteur analytics (consentement ANALYTICS)', () => {
  it('avec consentement → analyticsSessionCount incrémenté + analyticsLastActionAt mis à jour', async () => {
    const u = await mkUser()
    await grant(u.id, 'ANALYTICS')
    expect((await db.user.findUnique({ where: { id: u.id } }))!.analyticsSessionCount).toBe(0)
    const ok = await trackSession(u.id)
    expect(ok).toBe(true)
    const row = await db.user.findUnique({ where: { id: u.id }, select: { analyticsSessionCount: true, analyticsLastActionAt: true } })
    expect(row!.analyticsSessionCount).toBe(1) // premier appel
    expect(row!.analyticsLastActionAt).not.toBeNull()
  })

  it('sans consentement → no-op silencieux + log TRACKING_SKIPPED_NO_CONSENT', async () => {
    const u = await mkUser()
    const spy = vi.spyOn(console, 'log')
    const ok = await trackSession(u.id)
    expect(ok).toBe(false)
    const row = await db.user.findUnique({ where: { id: u.id }, select: { analyticsSessionCount: true, analyticsLastActionAt: true } })
    expect(row!.analyticsSessionCount).toBe(0)
    expect(row!.analyticsLastActionAt).toBeNull()
    expect(spy.mock.calls.some((c) => String(c[0]).includes('TRACKING_SKIPPED_NO_CONSENT ANALYTICS'))).toBe(true)
  })
})

describe('getCollectedData — transparence RGPD', () => {
  it('retourne uniquement les champs collectés + dates + état des consentements', async () => {
    const u = await mkUser()
    for (const t of ['DEVICE_INFO', 'GEOLOCATION', 'WHATSAPP', 'ANALYTICS'] as ConsentType[]) await grant(u.id, t)
    await collectDeviceInfo(u.id, UA_IPHONE, { ip: '203.0.113.9' })
    await collectLocation(u.id, -4.4419, 15.2662, 25)
    await setWhatsAppNumber(u.id, '+243812345678')
    await trackSession(u.id)
    const d = await getCollectedData(u.id)
    expect(Object.keys(d).sort()).toEqual(['analytics', 'consents', 'device', 'location', 'whatsapp'])
    expect(d.device).toEqual({ model: 'iPhone', os: 'iOS 17.4' })
    expect(d.location).toMatchObject({ lat: -4.4419, lng: 15.2662, accuracy: 25 })
    expect(typeof d.location!.at).toBe('string')
    expect(d.whatsapp).toBe('+243812345678')
    expect(d.analytics.sessionCount).toBe(1)
    expect(typeof d.analytics.lastActionAt).toBe('string')
    expect(d.consents).toEqual({ DEVICE_INFO: true, GEOLOCATION: true, WHATSAPP: true, ANALYTICS: true })
  })

  it('user vierge → tout null / compteurs à 0 + consentements jamais décidés', async () => {
    const u = await mkUser()
    const d = await getCollectedData(u.id)
    expect(d.device).toBeNull()
    expect(d.location).toBeNull()
    expect(d.whatsapp).toBeNull()
    expect(d.analytics).toEqual({ sessionCount: 0, lastActionAt: null })
    expect(d.consents).toEqual({ DEVICE_INFO: false, GEOLOCATION: false, WHATSAPP: false, ANALYTICS: false })
  })
})

describe('purgeUserData — purge par finalité (révocation)', () => {
  it('WHATSAPP → whatsappNumber null', async () => {
    const u = await mkUser()
    await grant(u.id, 'WHATSAPP')
    await setWhatsAppNumber(u.id, '+243812345678')
    expect(await purgeUserData(u.id, 'WHATSAPP')).toBe(1)
    const row = await db.user.findUnique({ where: { id: u.id }, select: { whatsappNumber: true } })
    expect(row?.whatsappNumber).toBeNull()
  })

  it('GEOLOCATION → lastKnownLocation null', async () => {
    const u = await mkUser()
    await grant(u.id, 'GEOLOCATION')
    await collectLocation(u.id, -4.4419, 15.2662, 25)
    await purgeUserData(u.id, 'GEOLOCATION')
    const row = await db.user.findUnique({ where: { id: u.id }, select: { lastKnownLocation: true } })
    expect(row?.lastKnownLocation).toBeNull()
  })

  it('DEVICE_INFO → deviceModel/deviceOs null', async () => {
    const u = await mkUser()
    await grant(u.id, 'DEVICE_INFO')
    await collectDeviceInfo(u.id, UA_IPHONE, { ip: '203.0.113.5' })
    await purgeUserData(u.id, 'DEVICE_INFO')
    const row = await db.user.findUnique({ where: { id: u.id }, select: { deviceModel: true, deviceOs: true } })
    expect(row?.deviceModel).toBeNull()
    expect(row?.deviceOs).toBeNull()
  })

  it('ANALYTICS → compteurs remis à zéro', async () => {
    const u = await mkUser()
    await grant(u.id, 'ANALYTICS')
    await trackSession(u.id)
    await trackSession(u.id)
    expect((await db.user.findUnique({ where: { id: u.id } }))!.analyticsSessionCount).toBe(2)
    await purgeUserData(u.id, 'ANALYTICS')
    const row = await db.user.findUnique({ where: { id: u.id }, select: { analyticsSessionCount: true, analyticsLastActionAt: true } })
    expect(row!.analyticsSessionCount).toBe(0)
    expect(row!.analyticsLastActionAt).toBeNull()
  })
})

describe('wipeAllCollectedData — droit à l\u2019effacement total', () => {
  it('toutes les données collectées à null en un appel + preuve de refus posée', async () => {
    const u = await mkUser()
    for (const t of ['DEVICE_INFO', 'GEOLOCATION', 'WHATSAPP', 'ANALYTICS'] as ConsentType[]) await grant(u.id, t)
    await collectDeviceInfo(u.id, UA_IPHONE, { ip: '203.0.113.5' })
    await collectLocation(u.id, -4.4419, 15.2662, 25)
    await setWhatsAppNumber(u.id, '+243812345678')
    await trackSession(u.id)
    await trackSession(u.id)

    await wipeAllCollectedData(u.id)

    const row = await db.user.findUnique({
      where: { id: u.id },
      select: { deviceModel: true, deviceOs: true, lastKnownLocation: true, whatsappNumber: true, analyticsSessionCount: true, analyticsLastActionAt: true },
    })
    expect(row).toMatchObject({
      deviceModel: null,
      deviceOs: null,
      lastKnownLocation: null,
      whatsappNumber: null,
      analyticsSessionCount: 0,
      analyticsLastActionAt: null,
    })
    const d = await getCollectedData(u.id)
    expect(d.device).toBeNull()
    expect(d.location).toBeNull()
    expect(d.whatsapp).toBeNull()
    // refuseAllConsents → preuve de refus horodatée sur les 4 finalités
    expect(d.consents).toEqual({ DEVICE_INFO: false, GEOLOCATION: false, WHATSAPP: false, ANALYTICS: false })
    const erased = await db.auditLog.findFirst({ where: { actorId: u.id, action: 'DATA_ERASED' } })
    expect(erased).not.toBeNull()
    expect(erased?.meta).toContain('ALL')
  })
})
