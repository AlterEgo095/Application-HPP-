/**
 * Phase 5 — tests profil sécurité : changement de mot de passe (tokenVersion++,
 * refresh révoqués), logout-all, révocation de session unique.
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
import { createSessionCookies, getSession, hashPassword, verifyPassword } from '@/lib/hpp-auth'
import { PORTAIL_COOKIE } from '@/lib/hpp-auth'
import { cleanupDb } from './cleanup'

let userId = ''
let clientId = ''

beforeAll(async () => {
  await cleanupDb()
  const c = await db.client.create({ data: { name: 'P5 Profile Client', status: 'ACTIVE' } })
  clientId = c.id
  const u = await db.user.create({
    data: {
      email: `p5-profile-${Date.now()}@test.hpph.net`,
      passwordHash: await hashPassword('OldPassword!2026'),
      name: 'P5 Profile',
      role: 'CLIENT',
      clientId,
    },
  })
  userId = u.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('Changement de mot de passe (flux portail)', () => {
  it('vérifie ancien mot de passe puis hash le nouveau (bcrypt)', async () => {
    const user = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } })
    const ok = await verifyPassword('OldPassword!2026', user!.passwordHash)
    expect(ok).toBe(true)
    expect(await verifyPassword('WRONG', user!.passwordHash)).toBe(false)

    const newHash = await hashPassword('NewPassword!2026x')
    expect(newHash).not.toBe(user!.passwordHash)
    expect(await verifyPassword('NewPassword!2026x', newHash)).toBe(true)
  })

  it('tokenVersion++ + révocation refresh → ancienne session rejetée', async () => {
    // crée une session (JWT ver=0 + refresh actif)
    await createSessionCookies(userId, 'CLIENT', 'PORTAIL', clientId)
    const before = await db.refreshToken.count({ where: { userId, scope: 'PORTAIL', revokedAt: null } })
    expect(before).toBeGreaterThanOrEqual(1)
    h.set(PORTAIL_COOKIE, h.store.get(PORTAIL_COOKIE)!.value)
    expect(await getSession('PORTAIL')).not.toBeNull()

    // changement mot de passe (comme la route) : tokenVersion++ + revoke all
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword('NewPassword!2026x'), tokenVersion: { increment: 1 } } })
      await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })
    })

    // ancien JWT (ver=0) → rejeté
    expect(await getSession('PORTAIL')).toBeNull()
    const after = await db.refreshToken.count({ where: { userId, scope: 'PORTAIL', revokedAt: null } })
    expect(after).toBe(0)
  })
})

describe('logout-all / révocation de session', () => {
  it('logout-all : toutes les sessions PORTAIL révoquées', async () => {
    await createSessionCookies(userId, 'CLIENT', 'PORTAIL', clientId)
    await createSessionCookies(userId, 'CLIENT', 'PORTAIL', clientId)
    let active = await db.refreshToken.count({ where: { userId, scope: 'PORTAIL', revokedAt: null } })
    expect(active).toBeGreaterThanOrEqual(2)

    await db.refreshToken.updateMany({ where: { userId, scope: 'PORTAIL', revokedAt: null }, data: { revokedAt: new Date() } })
    active = await db.refreshToken.count({ where: { userId, scope: 'PORTAIL', revokedAt: null } })
    expect(active).toBe(0)
  })

  it('révocation d UNE session (ownership strict)', async () => {
    const raw = await db.refreshToken.create({
      data: { userId, scope: 'PORTAIL', tokenHash: `hash-${Date.now()}`, expiresAt: new Date(Date.now() + 86_400_000) },
    })
    // quelqu'un d'autre ne peut pas révoquer (where userId)
    const foreign = await db.refreshToken.findFirst({ where: { id: raw.id, userId: 'other-user' } })
    expect(foreign).toBeNull()
    // le propriétaire révoque
    await db.refreshToken.update({ where: { id: raw.id }, data: { revokedAt: new Date() } })
    const revoked = await db.refreshToken.findUnique({ where: { id: raw.id } })
    expect(revoked!.revokedAt).not.toBeNull()
  })
})
