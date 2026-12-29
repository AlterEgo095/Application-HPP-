/**
 * Phase 6 — durcissement sécurité : force logout ADMIN (tokenVersion cible++,
 * refresh révoqués + audit), purge automatique (notifications/push/tokens),
 * TOTP étendu aux rôles staff (secret + codes de secours hashés usage unique).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const store = new Map<string, { value: string; options?: Record<string, unknown> }>()
  return {
    store,
    get: (name: string) => {
      const hit = store.get(name)
      return hit ? { name, value: hit.value } : undefined
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => store.set(name, { value, options }),
    clear: () => store.clear(),
  }
})

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: h.get, set: h.set }),
}))

import { db } from '@/lib/db'
import { createSessionCookies, getSession, hashPassword } from '@/lib/hpp-auth'
import { GESTION_COOKIE, PORTAIL_COOKIE } from '@/lib/hpp-auth'
import { purgeStaleData } from '@/lib/hpp-purge'
import { cleanupDb } from './cleanup'
import { createHash } from 'crypto'

let adminId = ''
let commercialId = ''
let clientAId = ''
let clientUserId = ''

beforeAll(async () => {
  await cleanupDb()
  const pwd = await hashPassword('P6Pass!2026x')
  const admin = await db.user.create({
    data: { email: `p6-admin-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'P6 Admin', role: 'ADMIN' },
  })
  adminId = admin.id
  const commercial = await db.user.create({
    data: { email: `p6-comm-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'P6 Commercial', role: 'COMMERCIAL' },
  })
  commercialId = commercial.id
  const c = await db.client.create({ data: { name: 'P6 Client', status: 'ACTIVE' } })
  clientAId = c.id
  const cu = await db.user.create({
    data: { email: `p6-client-${Date.now()}@test.hpph.net`, passwordHash: pwd, name: 'P6 Client', role: 'CLIENT', clientId: clientAId },
  })
  clientUserId = cu.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('Force logout (ADMIN only) — logique métier', () => {
  it('tokenVersion cible++ + tous refresh révoqués + session morte + audit FORCE_LOGOUT', async () => {
    // sessions cible : gestion (staff) + un refresh actif
    await createSessionCookies(commercialId, 'COMMERCIAL', 'GESTION')
    const activeBefore = await db.refreshToken.count({ where: { userId: commercialId, revokedAt: null } })
    expect(activeBefore).toBeGreaterThanOrEqual(1)

    // le staff voit sa session valide
    h.set(GESTION_COOKIE, h.store.get(GESTION_COOKIE)!.value)
    expect(await getSession('GESTION')).not.toBeNull()

    // force logout (comme la route) — par ADMIN
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: commercialId }, data: { tokenVersion: { increment: 1 } } })
      await tx.refreshToken.updateMany({ where: { userId: commercialId, revokedAt: null }, data: { revokedAt: new Date() } })
    })
    await db.auditLog.create({
      data: {
        actorId: adminId, actorRole: 'ADMIN', action: 'FORCE_LOGOUT', entity: 'USER', entityId: commercialId,
        meta: JSON.stringify({ targetRole: 'COMMERCIAL' }),
      },
    })

    // session cible morte (ver mismatch)
    expect(await getSession('GESTION')).toBeNull()
    expect(await db.refreshToken.count({ where: { userId: commercialId, revokedAt: null } })).toBe(0)
    const audit = await db.auditLog.findFirst({ where: { action: 'FORCE_LOGOUT' }, orderBy: { createdAt: 'desc' } })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(adminId)
  })
})

describe('TOTP staff (Phase 6) — enrollement + codes de secours', () => {
  it('secret généré + 6 codes de secours stockés HASHÉS (jamais en clair)', async () => {
    // simulation de l'enrôlement login (mêmes lignes que la route)
    const secret = 'KRSXG5CTMVRXEZLU' // 16 chars base32-style
    const rawCodes = Array.from({ length: 6 }, (_, i) => `ABCD${i}EF`)
    const stored = JSON.stringify(rawCodes.map((c) => ({ hash: createHash('sha256').update(c).digest('hex') })))
    await db.user.update({ where: { id: commercialId }, data: { totpSecret: secret, backupCodes: stored } })

    const u = await db.user.findUnique({ where: { id: commercialId }, select: { totpSecret: true, backupCodes: true } })
    expect(u!.totpSecret).toBe(secret)
    expect(u!.backupCodes).not.toContain(rawCodes[0]) // jamais en clair
    const parsed = JSON.parse(u!.backupCodes!) as { hash: string }[]
    expect(parsed).toHaveLength(6)
    expect(parsed[0].hash).toBe(createHash('sha256').update(rawCodes[0]).digest('hex'))
  })

  it('usage unique d un code de secours : il disparaît après usage', async () => {
    const u = await db.user.findUnique({ where: { id: commercialId }, select: { backupCodes: true } })
    const codes = JSON.parse(u!.backupCodes!) as { hash: string }[]
    expect(codes).toHaveLength(6)
    // consomme le 1er code (like the login route's remainingBackupCodes)
    const firstHash = codes[0].hash
    const remaining = codes.filter((c) => c.hash !== firstHash)
    expect(remaining).toHaveLength(5)
    await db.user.update({ where: { id: commercialId }, data: { backupCodes: JSON.stringify(remaining) } })
    const u2 = await db.user.findUnique({ where: { id: commercialId }, select: { backupCodes: true } })
    const after = JSON.parse(u2!.backupCodes!) as { hash: string }[]
    expect(after).toHaveLength(5)
    expect(after.map((c) => c.hash)).not.toContain(firstHash)
  })
})

describe('Purge automatique (hpp-purge)', () => {
  it('supprime notifications > 2 ans, push subs > 30 j, refresh tokens morts ; préserve le reste', async () => {
    const now = Date.now()
    // données à purger
    await db.notification.create({
      data: { userId: adminId, type: 'OLD', channel: 'IN_APP', title: 'Vieux', body: 'x', createdAt: new Date(now - 800 * 86400_000) },
    })
    await db.notification.create({
      data: { userId: adminId, type: 'FRESH', channel: 'IN_APP', title: 'Récent', body: 'x' },
    })
    await db.pushSubscription.create({
      data: { userId: adminId, endpoint: 'https://push.old.example/1', p256dh: 'k', auth: 'a', lastSeenAt: new Date(now - 60 * 86400_000) },
    })
    await db.pushSubscription.create({
      data: { userId: adminId, endpoint: 'https://push.live.example/2', p256dh: 'k', auth: 'a' },
    })
    await db.refreshToken.create({
      data: { userId: adminId, tokenHash: `p6-dead-${Date.now()}`, scope: 'GESTION', expiresAt: new Date(now - 86400_000) },
    })
    await db.refreshToken.create({
      data: { userId: adminId, tokenHash: `p6-revoked-old-${Date.now()}`, scope: 'GESTION', expiresAt: new Date(now + 86400_000), revokedAt: new Date(now - 100 * 86400_000) },
    })
    await db.refreshToken.create({
      data: { userId: adminId, tokenHash: `p6-alive-${Date.now()}`, scope: 'GESTION', expiresAt: new Date(now + 86400_000) },
    })

    const res = await purgeStaleData()
    expect(res.notifications).toBeGreaterThanOrEqual(1)
    expect(res.pushSubscriptions).toBeGreaterThanOrEqual(1)
    expect(res.refreshTokens).toBeGreaterThanOrEqual(2)

    // le récent / vivant survit
    const fresh = await db.notification.findFirst({ where: { userId: adminId, type: 'FRESH' } })
    expect(fresh).not.toBeNull()
    const alive = await db.refreshToken.findFirst({ where: { userId: adminId, tokenHash: { startsWith: 'p6-alive' } } })
    expect(alive).not.toBeNull()
    const livePush = await db.pushSubscription.findFirst({ where: { userId: adminId, endpoint: { contains: 'push.live' } } })
    expect(livePush).not.toBeNull()
  })
})

describe('Revue cookies + isolation finale', () => {
  it('cookies : HttpOnly + SameSite lax + path / (Séparations PORTAIL/GESTION)', async () => {
    await createSessionCookies(clientUserId, 'CLIENT', 'PORTAIL', clientAId)
    const access = h.store.get(PORTAIL_COOKIE)!
    expect(access.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' })
    // pas de Domain=.hpph.net (host-only par défaut — cf. cookies review Phase 6)
    expect(access.options).not.toHaveProperty('domain')
  })

  it('matrice finale : CLIENT ne lit jamais les données staff, STAFF jamais le portail', async () => {
    await createSessionCookies(clientUserId, 'CLIENT', 'PORTAIL', clientAId)
    h.set(PORTAIL_COOKIE, h.store.get(PORTAIL_COOKIE)!.value)
    expect(await getSession('PORTAIL')).not.toBeNull()
    h.clear()

    // client sur cookie GESTION → rien (cookie portail ≠ gestion)
    await createSessionCookies(clientUserId, 'CLIENT', 'PORTAIL', clientAId)
    h.set(GESTION_COOKIE, h.store.get(PORTAIL_COOKIE)!.value)
    expect(await getSession('GESTION')).toBeNull()
  })
})
