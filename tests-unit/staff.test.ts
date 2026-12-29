/**
 * Phase 7.5 GAP-ADMIN-1 — tests hpp-staff.ts.
 * Couvre : password temp 16 chars (4 classes), création (bcrypt + tokenVersion 0),
 * reset password (tokenVersion++ → ancien JWT 401), désactivation (sessions révoquées,
 * login bloqué), réactivation, protections (dernier ADMIN, self-deactivate,
 * self-role-change), sessions actives + révocation unitaire, audit actions.
 *
 * DB : test-custom.db dédiée (cf. tests-unit/setup.ts). next/headers mocké.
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
import { HttpError } from '@/lib/hpp-errors'
import {
  countActiveAdmins,
  createStaff,
  deactivateStaff,
  generateTempPassword,
  getStaffDetail,
  listStaff,
  listStaffSessions,
  reactivateStaff,
  resetStaffPassword,
  revokeStaffSession,
  updateStaff,
} from '@/lib/hpp-staff'
import { cleanupDb } from './cleanup'

let ADMIN = { sub: '', role: 'ADMIN' }

let adminId = ''
let commercialId = ''
let secondAdminId = ''

beforeAll(async () => {
  await cleanupDb()
  const admin = await db.user.create({
    data: { email: `p75-admin-${Date.now()}@test.hpph.net`, passwordHash: await hashPassword('Admin!2026x'), name: 'Admin P75', role: 'ADMIN' },
  })
  adminId = admin.id
  ADMIN = { sub: adminId, role: 'ADMIN' }
  const comm = await db.user.create({
    data: { email: `p75-comm-${Date.now()}@test.hpph.net`, passwordHash: await hashPassword('Comm!2026x'), name: 'Commercial P75', role: 'COMMERCIAL' },
  })
  commercialId = comm.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('generateTempPassword', () => {
  it('génère 16 chars avec ≥1 majuscule, minuscule, chiffre, symbole', () => {
    for (let i = 0; i < 20; i++) {
      const pw = generateTempPassword()
      expect(pw.length).toBe(16)
      expect(pw).toMatch(/[A-Z]/)
      expect(pw).toMatch(/[a-z]/)
      expect(pw).toMatch(/[0-9]/)
      expect(pw).toMatch(/[!@#$%&*+\-?]/)
    }
  })

  it('produit des passwords distincts (entropy)', () => {
    const set = new Set(Array.from({ length: 20 }, () => generateTempPassword()))
    expect(set.size).toBe(20)
  })
})

describe('createStaff', () => {
  it('crée le staff : bcrypt valide, tokenVersion 0, password temp retourné une fois', async () => {
    const { user, tempPassword } = await createStaff(ADMIN, {
      name: 'Nouveau Staff',
      email: `p75-new-${Date.now()}@test.hpph.net`,
      role: 'OPERATIONS',
    })
    expect(user.isActive).toBe(true)
    expect(user.tokenVersion).toBe(0)
    expect(user.passwordHash).not.toContain(tempPassword!)
    expect(await verifyPassword(tempPassword!, user.passwordHash)).toBe(true)
    const audit = await db.auditLog.findFirst({ where: { entity: 'User', entityId: user.id, action: 'STAFF_CREATED' } })
    expect(audit).not.toBeNull()
  })

  it('409 EMAIL_COLLISION si email déjà pris', async () => {
    await expect(
      createStaff(ADMIN, { name: 'Dup', email: (await db.user.findUnique({ where: { id: adminId } }))!.email, role: 'OPERATIONS' }),
    ).rejects.toMatchObject({ status: 409, code: 'EMAIL_COLLISION' })
  })

  it('mode INVITATION sans SMTP → 503 SMTP_DORMANT', async () => {
    const prev = process.env.SMTP_HOST
    delete process.env.SMTP_HOST
    try {
      await expect(
        createStaff(ADMIN, { name: 'Inv', email: `p75-inv-${Date.now()}@test.hpph.net`, role: 'COMMERCIAL', mode: 'INVITATION' }),
      ).rejects.toMatchObject({ status: 503, code: 'SMTP_DORMANT' })
    } finally {
      if (prev) process.env.SMTP_HOST = prev
    }
  })
})

describe('updateStaff', () => {
  it('modifie nom/email/rôle + audit STAFF_UPDATED', async () => {
    const { user } = await createStaff(ADMIN, { name: 'Avant Modif', email: `p75-upd-${Date.now()}@test.hpph.net`, role: 'COMMERCIAL' })
    const updated = await updateStaff(ADMIN, user.id, { name: 'Après Modif', role: 'OPERATIONS' })
    expect(updated.name).toBe('Après Modif')
    expect(updated.role).toBe('OPERATIONS')
    const audit = await db.auditLog.findFirst({ where: { entity: 'User', entityId: user.id, action: 'STAFF_UPDATED' } })
    expect(audit).not.toBeNull()
  })

  it('SELF_ROLE_CHANGE_FORBIDDEN : un ADMIN ne peut pas se retirer son rôle', async () => {
    await expect(updateStaff({ sub: adminId, role: 'ADMIN' }, adminId, { role: 'COMMERCIAL' })).rejects.toMatchObject({
      status: 400,
      code: 'SELF_ROLE_CHANGE_FORBIDDEN',
    })
  })

  it('LAST_ADMIN_PROTECTION : rétrograder le dernier ADMIN actif → 400', async () => {
    // acteur ≠ cible (le self-check sinon lève en premier)
    await expect(updateStaff({ sub: commercialId, role: 'ADMIN' }, adminId, { role: 'OPERATIONS' })).rejects.toMatchObject({
      status: 400,
      code: 'LAST_ADMIN_PROTECTION',
    })
  })

  it('rétrogradation OK si un autre ADMIN actif existe', async () => {
    const other = await db.user.create({
      data: { email: `p75-admin2-${Date.now()}@test.hpph.net`, passwordHash: await hashPassword('Admin2!2026'), name: 'Admin 2', role: 'ADMIN' },
    })
    secondAdminId = other.id
    expect(await countActiveAdmins()).toBe(2)
    const demoted = await updateStaff(ADMIN, secondAdminId, { role: 'OPERATIONS' })
    expect(demoted.role).toBe('OPERATIONS')
    expect(await countActiveAdmins()).toBe(1)
  })

  it('409 EMAIL_COLLISION si collision sur autre user', async () => {
    await expect(updateStaff(ADMIN, commercialId, { email: (await db.user.findUnique({ where: { id: adminId } }))!.email })).rejects.toMatchObject({
      status: 409,
      code: 'EMAIL_COLLISION',
    })
  })
})

describe('resetStaffPassword', () => {
  it('tokenVersion++ → ancien JWT invalide (401 équivalent), nouveau password OK, refresh révoqués', async () => {
    const { user, tempPassword } = await createStaff(ADMIN, { name: 'Reset Tgt', email: `p75-reset-${Date.now()}@test.hpph.net`, role: 'COMMERCIAL' })
    // session pré-reset
    await createSessionCookies(user.id, user.role, 'GESTION')
    const sessionBefore = await getSession('GESTION')
    expect(sessionBefore).not.toBeNull()

    const { tempPassword: newPw } = await resetStaffPassword(ADMIN, user.id)
    expect(newPw.length).toBe(16)

    // ancien JWT (ver obsolète) → null
    expect(await getSession('GESTION')).toBeNull()
    // refresh tokens tous révoqués
    const active = await db.refreshToken.count({ where: { userId: user.id, revokedAt: null } })
    expect(active).toBe(0)
    // ancien password rejeté, nouveau accepté
    const fresh = await db.user.findUnique({ where: { id: user.id } })
    expect(await verifyPassword(tempPassword, fresh!.passwordHash)).toBe(false)
    expect(await verifyPassword(newPw, fresh!.passwordHash)).toBe(true)

    const audit = await db.auditLog.findFirst({ where: { entity: 'User', entityId: user.id, action: 'STAFF_PASSWORD_RESET' } })
    expect(audit).not.toBeNull()
  })
})

describe('deactivateStaff / reactivateStaff', () => {
  it('désactive : sessions révoquées, login bloqué (isActive=false), traçabilité', async () => {
    const { user } = await createStaff(ADMIN, { name: 'Deact Tgt', email: `p75-deact-${Date.now()}@test.hpph.net`, role: 'OPERATIONS' })
    await createSessionCookies(user.id, user.role, 'GESTION')
    expect(await getSession('GESTION')).not.toBeNull()

    const u = await deactivateStaff(ADMIN, user.id, 'Fin de contrat test')
    expect(u.isActive).toBe(false)
    expect(u.deactivationReason).toBe('Fin de contrat test')
    expect(u.deactivatedBy).toBe(ADMIN.sub)

    // session morte (tokenVersion++ + isActive=false)
    expect(await getSession('GESTION')).toBeNull()
    const active = await db.refreshToken.count({ where: { userId: user.id, revokedAt: null } })
    expect(active).toBe(0)

    const audit = await db.auditLog.findFirst({ where: { entity: 'User', entityId: user.id, action: 'STAFF_DEACTIVATED' } })
    expect(audit).not.toBeNull()
  })

  it('SELF_DEACTIVATION_FORBIDDEN : un ADMIN ne peut pas se désactiver', async () => {
    await expect(deactivateStaff({ sub: adminId, role: 'ADMIN' }, adminId, 'auto')).rejects.toMatchObject({
      status: 400,
      code: 'SELF_DEACTIVATION_FORBIDDEN',
    })
  })

  it('LAST_ADMIN_PROTECTION : désactiver le dernier ADMIN actif → 400', async () => {
    await expect(deactivateStaff({ sub: commercialId, role: 'ADMIN' }, adminId, 'test dernier admin')).rejects.toMatchObject({
      status: 400,
      code: 'LAST_ADMIN_PROTECTION',
    })
  })

  it('ALREADY_INACTIVE / ALREADY_ACTIVE codes explicites', async () => {
    const { user } = await createStaff(ADMIN, { name: 'Twice', email: `p75-twice-${Date.now()}@test.hpph.net`, role: 'COMMERCIAL' })
    await deactivateStaff(ADMIN, user.id, 'raison 1')
    await expect(deactivateStaff(ADMIN, user.id, 'raison 2')).rejects.toMatchObject({ status: 400, code: 'ALREADY_INACTIVE' })
    await reactivateStaff(ADMIN, user.id)
    await expect(reactivateStaff(ADMIN, user.id)).rejects.toMatchObject({ status: 400, code: 'ALREADY_ACTIVE' })
  })

  it('réactivation : isActive=true, champs reset, tokenVersion++, login re-possible', async () => {
    const { user, tempPassword } = await createStaff(ADMIN, { name: 'React Tgt', email: `p75-react-${Date.now()}@test.hpph.net`, role: 'COMMERCIAL' })
    await deactivateStaff(ADMIN, user.id, 'congé')
    const u = await reactivateStaff(ADMIN, user.id)
    expect(u.isActive).toBe(true)
    expect(u.deactivatedAt).toBeNull()
    expect(u.tokenVersion).toBeGreaterThan(1)
    // login valide à nouveau (session reconstruite)
    await createSessionCookies(user.id, user.role, 'GESTION')
    expect(await getSession('GESTION')).not.toBeNull()
    // ancien password toujours valide (pas de reset)
    const fresh = await db.user.findUnique({ where: { id: user.id } })
    expect(await verifyPassword(tempPassword!, fresh!.passwordHash)).toBe(true)
    const audit = await db.auditLog.findFirst({ where: { entity: 'User', entityId: user.id, action: 'STAFF_REACTIVATED' } })
    expect(audit).not.toBeNull()
  })
})

describe('sessions & détail', () => {
  it('getStaffDetail : user + sessions actives + 10 dernières actions', async () => {
    const { user, tempPassword } = await createStaff(ADMIN, { name: 'Detail Tgt', email: `p75-detail-${Date.now()}@test.hpph.net`, role: 'COMMERCIAL' })
    await createSessionCookies(user.id, user.role, 'GESTION')
    // action du user cible (audit avec actorId = user.id)
    await db.auditLog.create({ data: { actorId: user.id, actorRole: 'COMMERCIAL', action: 'LOGIN', entity: 'USER', entityId: user.id } })
    const detail = await getStaffDetail(user.id)
    expect(detail.user.email).toBe(user.email.toLowerCase())
    expect(detail.sessions.length).toBeGreaterThanOrEqual(1)
    expect(detail.recentActions.length).toBeGreaterThan(0)
    void tempPassword
  })

  it('listStaffSessions / revokeStaffSession : révocation unitaire + audit', async () => {
    const { user } = await createStaff(ADMIN, { name: 'Sess Tgt', email: `p75-sess-${Date.now()}@test.hpph.net`, role: 'COMMERCIAL' })
    await createSessionCookies(user.id, user.role, 'GESTION')
    await createSessionCookies(user.id, user.role, 'GESTION')
    const sessions = await listStaffSessions(user.id)
    expect(sessions.length).toBe(2)
    await revokeStaffSession(ADMIN, user.id, sessions[0].id)
    const after = await listStaffSessions(user.id)
    expect(after.length).toBe(1)
    const audit = await db.auditLog.findFirst({ where: { entity: 'User', entityId: user.id, action: 'STAFF_SESSION_REVOKED' } })
    expect(audit).not.toBeNull()
    // session inexistante → 404
    await expect(revokeStaffSession(ADMIN, user.id, sessions[0].id)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })
})

describe('listStaff', () => {
  it('filtres role / active / search + tri name', async () => {
    const all = await listStaff()
    expect(all.length).toBeGreaterThanOrEqual(3)
    const admins = await listStaff({ role: 'ADMIN' })
    expect(admins.every((u) => u.role === 'ADMIN')).toBe(true)
    const activeOnly = await listStaff({ active: true })
    expect(activeOnly.every((u) => u.isActive)).toBe(true)
    const byName = await listStaff({ sort: 'name' })
    const names = byName.map((u) => u.name)
    expect([...names].sort()).toEqual(names)
    const searched = await listStaff({ search: 'Admin P75' })
    expect(searched.some((u) => u.id === adminId)).toBe(true)
  })

  it('n\u2019expose jamais passwordHash ni totpSecret', async () => {
    const all = await listStaff()
    for (const u of all) {
      expect((u as Record<string, unknown>).passwordHash).toBeUndefined()
      expect((u as Record<string, unknown>).totpSecret).toBeUndefined()
    }
  })
})

describe('HttpError import contract', () => {
  it('les erreurs de service sont des HttpError avec code exploitable', async () => {
    try {
      // acteur ≠ cible : la protection dernier ADMIN doit lever (pas le self-check)
      await deactivateStaff({ sub: commercialId, role: 'ADMIN' }, adminId, 'x')
      expect.unreachable('doit lever')
    } catch (e) {
      expect(e).toBeInstanceOf(HttpError)
      expect((e as HttpError).code).toBe('LAST_ADMIN_PROTECTION')
    }
  })
})
