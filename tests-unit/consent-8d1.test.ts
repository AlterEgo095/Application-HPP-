/**
 * Tests consentement RGPD granulaire Phase 8D-1 (D-P8D-1=A) :
 * - grant / revoke (upsert idempotent sur @@unique(userId, consentType), purge déclenchée)
 * - hasConsent : seule décision serveur (jamais confiée au client)
 * - 4 finalités : DEVICE_INFO | GEOLOCATION | WHATSAPP | ANALYTICS
 * - purgeConsentData : nullage des colonnes concernées + reset compteurs ANALYTICS + purgedAt
 * - audit CONSENT_GRANTED / CONSENT_REVOKED / CONSENT_DATA_PURGED sans valeur de données (PII)
 * - filet cron purgeExpiredConsents (révoqués non purgés)
 *
 * DB : test-custom.db dédiée.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import {
  acceptAllConsents,
  CONSENT_TYPES,
  CONSENT_VERSION,
  grantConsent,
  hasConsent,
  isConsentType,
  purgeConsentData,
  purgeExpiredConsents,
  refuseAllConsents,
  revokeConsent,
  getUserConsents,
} from '@/lib/hpp-consent'
import { HttpError } from '@/lib/hpp-errors'

beforeEach(async () => {
  await db.userConsent.deleteMany()
  await cleanupDb()
})

afterAll(async () => {
  await db.$disconnect()
})

// ---------- Helpers ----------

let seq = 0

async function mkUser(tag: string, extra: Record<string, unknown> = {}) {
  seq++
  return db.user.create({
    data: {
      email: `8d-${tag}-${seq}@test.hpp`,
      passwordHash: 'x',
      name: `User ${tag}`,
      role: 'CLIENT',
      ...extra,
    },
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Attend (max 4 s) qu'une condition devienne vraie — purges fire-and-forget de revokeConsent. */
async function waitFor(fn: () => Promise<boolean>, timeoutMs = 4000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await fn()) return true
    await sleep(40)
  }
  return await fn()
}

async function expectHttpError(p: Promise<unknown>, status: number, code: string) {
  try {
    await p
    expect.unreachable(`attendait HttpError ${status} ${code}`)
  } catch (e) {
    expect(e).toBeInstanceOf(HttpError)
    expect((e as HttpError).status).toBe(status)
    expect((e as HttpError).code).toBe(code)
  }
}

// ---------- grant ----------

describe('grantConsent — opt-in explicite horodaté', () => {
  it('grant : crée le consentement (granted=true, grantedAt ~now, version 1.0, ip/ua tracés)', async () => {
    const u = await mkUser('grant')
    const state = await grantConsent(u.id, 'WHATSAPP', { ip: '10.0.0.1', userAgent: 'Mozilla/5.0 HPPTest', actorRole: 'CLIENT' })
    expect(state.granted).toBe(true)
    expect(state.decided).toBe(true)
    expect(state.version).toBe(CONSENT_VERSION)
    expect(state.revokedAt).toBeNull()
    const row = await db.userConsent.findUnique({ where: { userId_consentType: { userId: u.id, consentType: 'WHATSAPP' } } })
    expect(row).not.toBeNull()
    expect(row!.granted).toBe(true)
    expect(Math.abs(row!.grantedAt.getTime() - Date.now())).toBeLessThan(5000)
    expect(row!.ipAddress).toBe('10.0.0.1')
    expect(row!.userAgent).toBe('Mozilla/5.0 HPPTest')
    expect(row!.purgedAt).toBeNull()
  })

  it('re-grant : upsert sur @@unique(userId, consentType) — pas de doublon, revokedAt effacé', async () => {
    const u = await mkUser('regrant')
    await grantConsent(u.id, 'DEVICE_INFO')
    // Simulation d'une révocation antérieure (sans déclencher la purge async de revokeConsent)
    await db.userConsent.update({
      where: { userId_consentType: { userId: u.id, consentType: 'DEVICE_INFO' } },
      data: { granted: false, revokedAt: new Date() },
    })
    const again = await grantConsent(u.id, 'DEVICE_INFO', { ip: '10.0.0.2' })
    expect(again.granted).toBe(true)
    expect(again.revokedAt).toBeNull()
    // Une seule ligne (upsert) — et grantedAt rafraîchi
    const rows = await db.userConsent.findMany({ where: { userId: u.id, consentType: 'DEVICE_INFO' } })
    expect(rows).toHaveLength(1)
    expect(rows[0].revokedAt).toBeNull()
    expect(rows[0].ipAddress).toBe('10.0.0.2')
    expect(Math.abs(rows[0].grantedAt.getTime() - Date.now())).toBeLessThan(5000)
  })

  it('grant après revokeConsent réel : réactivation → hasConsent true à nouveau', async () => {
    const u = await mkUser('reactivate', { whatsappNumber: '+243900000010' })
    await grantConsent(u.id, 'WHATSAPP')
    await revokeConsent(u.id, 'WHATSAPP', { actorRole: 'CLIENT' })
    expect(await hasConsent(u.id, 'WHATSAPP')).toBe(false)
    await grantConsent(u.id, 'WHATSAPP')
    expect(await hasConsent(u.id, 'WHATSAPP')).toBe(true)
    const state = await getUserConsents(u.id)
    expect(state.find((s) => s.consentType === 'WHATSAPP')!.granted).toBe(true)
    expect(state.find((s) => s.consentType === 'WHATSAPP')!.revokedAt).toBeNull()
  })
})

// ---------- revoke ----------

describe('revokeConsent — révocation + purge immédiate', () => {
  it('revoke : granted=false + revokedAt renseigné + purge des données déclenchée (whatsappNumber nullé)', async () => {
    const u = await mkUser('revoke', { whatsappNumber: '+243900000001' })
    await grantConsent(u.id, 'WHATSAPP', { ip: '10.0.0.3' })
    const state = await revokeConsent(u.id, 'WHATSAPP', { actorRole: 'CLIENT' })
    expect(state.granted).toBe(false)
    expect(state.revokedAt).not.toBeNull()
    expect(await hasConsent(u.id, 'WHATSAPP')).toBe(false)
    // Purge fire-and-forget : données nullées + purgedAt posé (filet cron en résilience)
    const purged = await waitFor(async () =>
      !!(await db.userConsent.findUnique({ where: { userId_consentType: { userId: u.id, consentType: 'WHATSAPP' } }, select: { purgedAt: true } }))!.purgedAt,
    )
    expect(purged).toBe(true)
    const fresh = await db.user.findUnique({ where: { id: u.id }, select: { whatsappNumber: true } })
    expect(fresh!.whatsappNumber).toBeNull()
  })

  it('revoke : sans décision préalable → 404 CONSENT_NOT_FOUND (on ne révoque pas ce qui n\u2019existe pas)', async () => {
    const u = await mkUser('revoke404')
    await expectHttpError(revokeConsent(u.id, 'ANALYTICS'), 404, 'CONSENT_NOT_FOUND')
  })
})

// ---------- hasConsent (décision côté serveur uniquement) ----------

describe('hasConsent — point de décision serveur', () => {
  it('true si granted && !revokedAt', async () => {
    const u = await mkUser('hasTrue')
    expect(await hasConsent(u.id, 'GEOLOCATION')).toBe(false)
    await grantConsent(u.id, 'GEOLOCATION')
    expect(await hasConsent(u.id, 'GEOLOCATION')).toBe(true)
  })

  it('false après révocation (granted=false OU revokedAt renseigné)', async () => {
    const u = await mkUser('hasFalse')
    await db.userConsent.create({ data: { userId: u.id, consentType: 'WHATSAPP', granted: false, revokedAt: new Date() } })
    expect(await hasConsent(u.id, 'WHATSAPP')).toBe(false)
    // Edge : granted=true mais revokedAt renseigné → toujours false
    await db.userConsent.create({ data: { userId: u.id, consentType: 'DEVICE_INFO', granted: true, revokedAt: new Date() } })
    expect(await hasConsent(u.id, 'DEVICE_INFO')).toBe(false)
  })

  it('false pour une finalité jamais décidée (aucune ligne — jamais pré-coché)', async () => {
    const u = await mkUser('hasNever')
    for (const type of CONSENT_TYPES) {
      expect(await hasConsent(u.id, type)).toBe(false)
    }
    expect(await db.userConsent.count({ where: { userId: u.id } })).toBe(0)
  })
})

// ---------- 4 finalités ----------

describe('4 finalités — DEVICE_INFO | GEOLOCATION | WHATSAPP | ANALYTICS', () => {
  it('CONSENT_TYPES exact (isConsentType, version 1.0) + getUserConsents : jamais décidé → decided=false (opt-in)', async () => {
    expect(CONSENT_TYPES).toEqual(['DEVICE_INFO', 'GEOLOCATION', 'WHATSAPP', 'ANALYTICS'])
    expect(CONSENT_VERSION).toBe('1.0')
    for (const t of CONSENT_TYPES) expect(isConsentType(t)).toBe(true)
    expect(isConsentType('COOKIES')).toBe(false)
    expect(isConsentType(42)).toBe(false)
    const u = await mkUser('states')
    const before = await getUserConsents(u.id)
    expect(before).toHaveLength(4)
    expect(before.map((s) => s.consentType)).toEqual(CONSENT_TYPES)
    for (const s of before) {
      expect(s.decided).toBe(false) // jamais pré-coché
      expect(s.granted).toBe(false)
      expect(s.revokedAt).toBeNull()
    }
    await grantConsent(u.id, 'WHATSAPP')
    await grantConsent(u.id, 'ANALYTICS')
    const after = await getUserConsents(u.id)
    expect(after.find((s) => s.consentType === 'WHATSAPP')!.decided).toBe(true)
    expect(after.find((s) => s.consentType === 'WHATSAPP')!.granted).toBe(true)
    expect(after.find((s) => s.consentType === 'ANALYTICS')!.decided).toBe(true)
    expect(after.find((s) => s.consentType === 'GEOLOCATION')!.decided).toBe(false)
    expect(after.find((s) => s.consentType === 'DEVICE_INFO')!.decided).toBe(false)
  })

  it('acceptAllConsents : 4 upserts granted=true en une transaction', async () => {
    const u = await mkUser('acceptAll')
    const states = await acceptAllConsents(u.id, { ip: '10.0.0.4', userAgent: 'UA-All' })
    expect(states).toHaveLength(4)
    for (const s of states) {
      expect(s.granted).toBe(true)
      expect(s.decided).toBe(true)
    }
    expect(await db.userConsent.count({ where: { userId: u.id } })).toBe(4)
    for (const t of CONSENT_TYPES) expect(await hasConsent(u.id, t)).toBe(true)
    // Idempotent : re-accept → toujours 4 lignes
    await acceptAllConsents(u.id)
    expect(await db.userConsent.count({ where: { userId: u.id } })).toBe(4)
  })

  it('refuseAllConsents : preuve de refus horodatée (granted=false + revokedAt) sur les 4 finalités', async () => {
    const u = await mkUser('refuseAll', { deviceModel: 'Pixel 8' })
    await acceptAllConsents(u.id)
    const states = await refuseAllConsents(u.id, { actorRole: 'CLIENT' })
    expect(states).toHaveLength(4)
    for (const s of states) {
      expect(s.granted).toBe(false)
      expect(s.revokedAt).not.toBeNull()
    }
    for (const t of CONSENT_TYPES) expect(await hasConsent(u.id, t)).toBe(false)
    // Purge des données déjà collectées (fire-and-forget) : deviceModel nullé
    const wiped = await waitFor(async () => (await db.user.findUnique({ where: { id: u.id }, select: { deviceModel: true } }))!.deviceModel === null)
    expect(wiped).toBe(true)
  })
})

// ---------- purgeConsentData — nullage des données par finalité ----------

describe('purgeConsentData — données nullées + purgedAt', () => {
  it('WHATSAPP : whatsappNumber nullé + purgedAt renseigné', async () => {
    const u = await mkUser('purgeWa', { whatsappNumber: '+243900000002' })
    await db.userConsent.create({ data: { userId: u.id, consentType: 'WHATSAPP', granted: false, revokedAt: new Date() } })
    expect(await purgeConsentData(u.id, ['WHATSAPP'])).toBe(1)
    const fresh = await db.user.findUnique({ where: { id: u.id }, select: { whatsappNumber: true } })
    expect(fresh!.whatsappNumber).toBeNull()
    const row = await db.userConsent.findUnique({ where: { userId_consentType: { userId: u.id, consentType: 'WHATSAPP' } } })
    expect(row!.purgedAt).not.toBeNull()
  })

  it('GEOLOCATION : lastKnownLocation nullé', async () => {
    const u = await mkUser('purgeGeo', { lastKnownLocation: '{"lat":-4.3,"lng":15.3,"at":"2026-01-01"}' })
    await db.userConsent.create({ data: { userId: u.id, consentType: 'GEOLOCATION', granted: false, revokedAt: new Date() } })
    expect(await purgeConsentData(u.id, ['GEOLOCATION'])).toBe(1)
    const fresh = await db.user.findUnique({ where: { id: u.id }, select: { lastKnownLocation: true } })
    expect(fresh!.lastKnownLocation).toBeNull()
  })

  it('DEVICE_INFO : deviceModel / deviceOs / lastKnownIp nullés', async () => {
    const u = await mkUser('purgeDev', { deviceModel: 'iPhone 15', deviceOs: 'iOS 18', lastKnownIp: '203.0.113.5' })
    await db.userConsent.create({ data: { userId: u.id, consentType: 'DEVICE_INFO', granted: false, revokedAt: new Date() } })
    expect(await purgeConsentData(u.id, ['DEVICE_INFO'])).toBe(1)
    const fresh = await db.user.findUnique({ where: { id: u.id }, select: { deviceModel: true, deviceOs: true, lastKnownIp: true } })
    expect(fresh!.deviceModel).toBeNull()
    expect(fresh!.deviceOs).toBeNull()
    expect(fresh!.lastKnownIp).toBeNull()
  })

  it('ANALYTICS : compteurs reset (analyticsSessionCount=0, analyticsLastActionAt=null)', async () => {
    const u = await mkUser('purgeAna', { analyticsSessionCount: 42 })
    await db.user.update({ where: { id: u.id }, data: { analyticsLastActionAt: new Date() } })
    await db.userConsent.create({ data: { userId: u.id, consentType: 'ANALYTICS', granted: false, revokedAt: new Date() } })
    expect(await purgeConsentData(u.id, ['ANALYTICS'])).toBe(1)
    const fresh = await db.user.findUnique({ where: { id: u.id }, select: { analyticsSessionCount: true, analyticsLastActionAt: true } })
    expect(fresh!.analyticsSessionCount).toBe(0)
    expect(fresh!.analyticsLastActionAt).toBeNull()
    const row = await db.userConsent.findUnique({ where: { userId_consentType: { userId: u.id, consentType: 'ANALYTICS' } } })
    expect(row!.purgedAt).not.toBeNull()
  })
})

// ---------- Audit sans PII ----------

describe('audit CONSENT_* — type + version uniquement, jamais de valeur de données', () => {
  it('CONSENT_GRANTED : meta = consentType + version ; ip/ua JAMAIS dans l\u2019audit (reste sur la row)', async () => {
    const u = await mkUser('auditGrant', { whatsappNumber: '+243900000003' })
    const state = await grantConsent(u.id, 'WHATSAPP', { ip: '203.0.113.9', userAgent: 'Mozilla/5.0 HPPAudit', actorRole: 'CLIENT' })
    const audit = await db.auditLog.findFirst({ where: { action: 'CONSENT_GRANTED', entity: 'UserConsent', entityId: state.consentType === 'WHATSAPP' ? undefined : undefined, actorId: u.id } })
    expect(audit).not.toBeNull()
    expect(audit!.entity).toBe('UserConsent')
    const meta = JSON.parse(audit!.meta!)
    expect(meta).toEqual({ consentType: 'WHATSAPP', version: '1.0' })
    // Aucune valeur de données personnelle dans l'audit
    expect(audit!.meta).not.toContain('203.0.113.9')
    expect(audit!.meta).not.toContain('HPPAudit')
    expect(audit!.meta).not.toContain('+243900000003')
  })

  it('CONSENT_REVOKED : meta = consentType + version de la row ; sans valeurs PII', async () => {
    const u = await mkUser('auditRevoke', { deviceModel: 'Pixel 9-SECRET' })
    await grantConsent(u.id, 'DEVICE_INFO')
    const state = await revokeConsent(u.id, 'DEVICE_INFO', { actorRole: 'CLIENT' })
    const audit = await db.auditLog.findFirst({ where: { action: 'CONSENT_REVOKED', entity: 'UserConsent', actorId: u.id }, orderBy: { createdAt: 'desc' } })
    expect(audit).not.toBeNull()
    expect(audit!.entityId).not.toBeNull()
    const meta = JSON.parse(audit!.meta!)
    expect(meta.consentType).toBe('DEVICE_INFO')
    expect(meta.version).toBe('1.0')
    expect(audit!.meta).not.toContain('Pixel 9-SECRET')
    // La purge async de la révocation est bien partie (purgedAt posé sous peu)
    const purged = await waitFor(async () =>
      !!(await db.userConsent.findUnique({ where: { userId_consentType: { userId: u.id, consentType: 'DEVICE_INFO' } }, select: { purgedAt: true } }))!.purgedAt,
    )
    expect(purged).toBe(true)
    expect(state.granted).toBe(false)
  })

  it('CONSENT_DATA_PURGED : 1 log par purge multi-finalités avec la liste des types (sans données)', async () => {
    const u = await mkUser('auditPurge', { whatsappNumber: '+243900000004', deviceModel: 'Galaxy S24', deviceOs: 'Android 15' })
    await db.userConsent.create({ data: { userId: u.id, consentType: 'WHATSAPP', granted: false, revokedAt: new Date() } })
    await db.userConsent.create({ data: { userId: u.id, consentType: 'DEVICE_INFO', granted: false, revokedAt: new Date() } })
    expect(await purgeConsentData(u.id, ['WHATSAPP', 'DEVICE_INFO'])).toBe(2)
    const audits = await db.auditLog.findMany({ where: { action: 'CONSENT_DATA_PURGED', entity: 'UserConsent', actorId: u.id } })
    expect(audits).toHaveLength(1)
    const meta = JSON.parse(audits[0].meta!)
    expect(meta.consentTypes).toEqual(['WHATSAPP', 'DEVICE_INFO'])
    expect(audits[0].meta).not.toContain('+243900000004')
    expect(audits[0].meta).not.toContain('Galaxy S24')
  })
})

// ---------- Filet cron ----------

describe('purgeExpiredConsents — filet cron daily (révoqués non purgés)', () => {
  it('purge les finalités révoquées avec purgedAt IS NULL (retour = nb, données nullées)', async () => {
    const u = await mkUser('cronPending', { whatsappNumber: '+243900000005' })
    await db.userConsent.create({ data: { userId: u.id, consentType: 'WHATSAPP', granted: false, revokedAt: new Date(), purgedAt: null } })
    expect(await purgeExpiredConsents()).toBe(1)
    const fresh = await db.user.findUnique({ where: { id: u.id }, select: { whatsappNumber: true } })
    expect(fresh!.whatsappNumber).toBeNull()
    const row = await db.userConsent.findUnique({ where: { userId_consentType: { userId: u.id, consentType: 'WHATSAPP' } } })
    expect(row!.purgedAt).not.toBeNull()
  })

  it('rien à purger → 0 (idempotent : déjà purgés ignorés, consentements actifs intacts)', async () => {
    const u = await mkUser('cronDone', { whatsappNumber: '+243900000006' })
    const u2 = await mkUser('cronActive', { deviceModel: 'Pixel 8' })
    // Déjà purgé → ignoré
    await db.userConsent.create({ data: { userId: u.id, consentType: 'WHATSAPP', granted: false, revokedAt: new Date(), purgedAt: new Date() } })
    // Consentement ACTIF → jamais purgé par le cron
    await db.userConsent.create({ data: { userId: u2.id, consentType: 'DEVICE_INFO', granted: true } })
    expect(await purgeExpiredConsents()).toBe(0)
    const active = await db.userConsent.findUnique({ where: { userId_consentType: { userId: u2.id, consentType: 'DEVICE_INFO' } } })
    expect(active!.purgedAt).toBeNull()
    const fresh = await db.user.findUnique({ where: { id: u2.id }, select: { deviceModel: true } })
    expect(fresh!.deviceModel).toBe('Pixel 8')
  })
})
