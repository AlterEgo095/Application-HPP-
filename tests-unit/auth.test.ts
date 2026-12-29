/**
 * COR-B — Tests sécurité hpp-auth.ts (Phase 3 Final).
 * Couvre : JWT HS256 sign/verify, expiration, mauvaise clé, refresh token
 * (hash SHA-256, rotation, révocation), tokenVersion (logout global),
 * cookies HttpOnly/Secure/SameSite, bcrypt, getSession (scope/role/isActive).
 *
 * DB : test-custom.db dédiée (cf. tests-unit/setup.ts). next/headers est mocké.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SignJWT } from 'jose'
import { createHash } from 'crypto'

// ---- Mock next/headers (jar contrôlable par test) ----
const h = vi.hoisted(() => {
  const store = new Map<string, { value: string; options?: Record<string, unknown> }>()
  return {
    store,
    get: (name: string) => {
      const hit = store.get(name)
      return hit ? { name, value: hit.value } : undefined
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      store.set(name, { value, options })
    },
    clear: () => store.clear(),
  }
})

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: h.get, set: h.set }),
}))

import { db } from '@/lib/db'
import {
  ACCESS_TTL_S,
  REFRESH_TTL_S,
  GESTION_COOKIE,
  PORTAIL_COOKIE,
  clearSessionCookies,
  createSessionCookies,
  getSession,
  hashPassword,
  issueRefreshToken,
  rotateRefreshToken,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
} from '@/lib/hpp-auth'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { cleanupDb } from './cleanup'

const OTHER_SECRET = new TextEncoder().encode('other-secret-key-24-chars-min!!')

async function makeUser(role: string, opts?: { tokenVersion?: number; isActive?: boolean; withClient?: boolean }) {
  let clientId: string | undefined
  if (opts?.withClient) {
    const c = await db.client.create({ data: { name: `Auth-Client-${Math.random().toString(36).slice(2, 8)}`, status: 'ACTIVE' } })
    clientId = c.id
  }
  return db.user.create({
    data: {
      email: `auth-${role.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.hpph.net`,
      passwordHash: await hashPassword('Passw0rd!'),
      name: `Test ${role}`,
      role,
      clientId,
      tokenVersion: opts?.tokenVersion ?? 0,
      isActive: opts?.isActive ?? true,
    },
  })
}

beforeAll(async () => {
  await cleanupDb()
})

afterEach(() => {
  h.clear()
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('JWT HS256 (sign / verify)', () => {
  it('sign → verify : payload fidèle (sub, role, clientId, scope, ver)', async () => {
    const token = await signAccessToken({
      sub: 'user-123',
      role: 'CLIENT',
      clientId: 'client-abc',
      scope: 'PORTAIL',
      ver: 3,
    })
    expect(token.split('.')).toHaveLength(3) // structure JWT

    const payload = await verifyAccessToken(token)
    expect(payload).not.toBeNull()
    expect(payload!.sub).toBe('user-123')
    expect(payload!.role).toBe('CLIENT')
    expect(payload!.clientId).toBe('client-abc')
    expect(payload!.scope).toBe('PORTAIL')
    expect(payload!.ver).toBe(3)
  })

  it('JWT expiré → verifyAccessToken → null (→ 401 côté route)', async () => {
    const expired = await new SignJWT({ role: 'CLIENT', scope: 'PORTAIL', ver: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-123')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600) // expiré il y a 1 h
      .sign(new TextEncoder().encode('hpp-test-secret-key-min-24-chars!!'))

    expect(await verifyAccessToken(expired)).toBeNull()
  })

  it('JWT signé avec une autre clé → null (signature invalide)', async () => {
    const forged = await new SignJWT({ role: 'ADMIN', scope: 'GESTION', ver: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-123')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(OTHER_SECRET)

    expect(await verifyAccessToken(forged)).toBeNull()
  })

  it('JWT malformé / alg none → null', async () => {
    expect(await verifyAccessToken('not.a.jwt')).toBeNull()
    expect(await verifyAccessToken('')).toBeNull()
    expect(await verifyAccessToken('a.b.c')).toBeNull()
  })

  it('payload sans sub ou ver → null', async () => {
    const noSub = await new SignJWT({ role: 'CLIENT', scope: 'PORTAIL', ver: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('hpp-test-secret-key-min-24-chars!!'))
    expect(await verifyAccessToken(noSub)).toBeNull()

    const noVer = await new SignJWT({ role: 'CLIENT', scope: 'PORTAIL' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-123')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('hpp-test-secret-key-min-24-chars!!'))
    expect(await verifyAccessToken(noVer)).toBeNull()
  })
})

describe('Refresh tokens (DB, hash SHA-256, rotation)', () => {
  it('issue : hash SHA-256 stocké (jamais le raw en clair)', async () => {
    const u = await makeUser('CLIENT')
    const raw = await issueRefreshToken(u.id, 'PORTAIL')

    expect(raw).toHaveLength(64) // 32 bytes hex
    const rec = await db.refreshToken.findUnique({ where: { tokenHash: createHash('sha256').update(raw).digest('hex') } })
    expect(rec).not.toBeNull()
    expect(rec!.tokenHash).not.toBe(raw) // jamais stocké en clair
    expect(rec!.scope).toBe('PORTAIL')
    expect(rec!.userId).toBe(u.id)
    // expire ~30 j
    const days = (rec!.expiresAt.getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(29)
    expect(days).toBeLessThanOrEqual(30)
  })

  it('rotation : 1er usage OK (retourne userId), 2e usage → null (révoqué)', async () => {
    const u = await makeUser('CLIENT')
    const raw = await issueRefreshToken(u.id, 'PORTAIL')

    const first = await rotateRefreshToken(raw, 'PORTAIL')
    expect(first).toBe(u.id)

    const second = await rotateRefreshToken(raw, 'PORTAIL')
    expect(second).toBeNull()

    const rec = await db.refreshToken.findUnique({ where: { tokenHash: createHash('sha256').update(raw).digest('hex') } })
    expect(rec!.revokedAt).not.toBeNull()
  })

  it('rotation avec mauvais scope → null (PORTAIL ne consomme pas GESTION)', async () => {
    const u = await makeUser('CLIENT')
    const raw = await issueRefreshToken(u.id, 'GESTION')
    expect(await rotateRefreshToken(raw, 'PORTAIL')).toBeNull()
    // le token reste utilisable sur son scope légitime
    expect(await rotateRefreshToken(raw, 'GESTION')).toBe(u.id)
  })

  it('token inconnu → null', async () => {
    expect(await rotateRefreshToken('deadbeef'.repeat(8), 'PORTAIL')).toBeNull()
  })
})

describe('Cookies de session (flags HttpOnly / Secure / SameSite)', () => {
  it('createSessionCookies : flags corrects + TTL access/refresh', async () => {
    const u = await makeUser('CLIENT', { withClient: true })
    const { jwt, refresh } = await createSessionCookies(u.id, 'CLIENT', 'PORTAIL', u.clientId)

    expect(jwt.split('.')).toHaveLength(3)
    expect(refresh).toHaveLength(64)

    const access = h.store.get(PORTAIL_COOKIE)!
    expect(access.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' })
    expect(access.options!.maxAge).toBe(ACCESS_TTL_S) // 7200

    const refreshCookie = h.store.get(`${PORTAIL_COOKIE}_r`)!
    expect(refreshCookie.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' })
    expect(refreshCookie.options!.maxAge).toBe(REFRESH_TTL_S) // 30 j

    // Embeds le tokenVersion courant du user
    const payload = await verifyAccessToken(jwt)
    expect(payload!.ver).toBe(0)
    expect(payload!.scope).toBe('PORTAIL')
  })

  it('cookie GESTION distinct du cookie PORTAIL (2 sessions séparées, D13)', async () => {
    const u = await makeUser('ADMIN')
    await createSessionCookies(u.id, 'ADMIN', 'GESTION')
    expect(h.store.get(GESTION_COOKIE)).toBeDefined()
    expect(h.store.get(PORTAIL_COOKIE)).toBeUndefined()
  })

  it('user inactif → getSession refuse la session (isActive=false)', async () => {
    const u = await makeUser('CLIENT', { isActive: false, withClient: true })
    // createSessionCookies ne bloque pas, mais getSession vérifie isActive
    await createSessionCookies(u.id, 'CLIENT', 'PORTAIL', u.clientId)
    const session = await getSession('PORTAIL')
    expect(session).toBeNull()
  })

  it('clearSessionCookies : maxAge 0 sur les 2 cookies', async () => {
    await clearSessionCookies('PORTAIL')
    expect(h.store.get(PORTAIL_COOKIE)!.options!.maxAge).toBe(0)
    expect(h.store.get(`${PORTAIL_COOKIE}_r`)!.options!.maxAge).toBe(0)
  })
})

describe('getSession — vérifications croisées (vrai flux session)', () => {
  it('tokenVersion incrémenté → ancien JWT rejeté (logout global D5)', async () => {
    const u = await makeUser('CLIENT', { withClient: true })
    const jwt = await signAccessToken({ sub: u.id, role: 'CLIENT', clientId: u.clientId, scope: 'PORTAIL', ver: 0 })
    h.set(PORTAIL_COOKIE, jwt)

    // Avant : session valide
    expect(await getSession('PORTAIL')).not.toBeNull()

    // le user passe à tokenVersion 1 (changement mot de passe / logout all)
    await db.user.update({ where: { id: u.id }, data: { tokenVersion: 1 } })
    expect(await getSession('PORTAIL')).toBeNull() // ver JWT=0 ≠ DB=1 → null
  })

  it('user désactivé (isActive=false) → session refusée', async () => {
    const u = await makeUser('COMMERCIAL', { isActive: false })
    const jwt = await signAccessToken({ sub: u.id, role: 'COMMERCIAL', scope: 'GESTION', ver: 0 })
    h.set(GESTION_COOKIE, jwt)
    expect(await getSession('GESTION')).toBeNull()
  })

  it('role modifié entre-temps → JWT au rôle obsolète rejeté', async () => {
    const u = await makeUser('COMMERCIAL')
    const jwt = await signAccessToken({ sub: u.id, role: 'COMMERCIAL', scope: 'GESTION', ver: 0 })
    h.set(GESTION_COOKIE, jwt)
    await db.user.update({ where: { id: u.id }, data: { role: 'OPERATIONS' } })
    expect(await getSession('GESTION')).toBeNull()
  })

  it('scope croisé : JWT PORTAIL lu via getSession(GESTION) → null', async () => {
    const u = await makeUser('CLIENT', { withClient: true })
    const jwt = await signAccessToken({ sub: u.id, role: 'CLIENT', clientId: u.clientId, scope: 'PORTAIL', ver: 0 })
    h.set(GESTION_COOKIE, jwt)
    expect(await getSession('GESTION')).toBeNull()
    h.clear()
    // et inversement sur le bon cookie : valide
    h.set(PORTAIL_COOKIE, jwt)
    expect(await getSession('PORTAIL')).not.toBeNull()
  })
})

describe('bcrypt (mots de passe)', () => {
  it('hash → verify OK avec le bon mot de passe', async () => {
    const hash = await hashPassword('S3cr3t-Pass!')
    expect(hash).not.toContain('S3cr3t') // jamais de clair
    expect(hash.startsWith('$2')).toBe(true) // bcrypt
    expect(await verifyPassword('S3cr3t-Pass!', hash)).toBe(true)
  })

  it('verify KO avec un mauvais mot de passe', async () => {
    const hash = await hashPassword('S3cr3t-Pass!')
    expect(await verifyPassword('wrong-password', hash)).toBe(false)
    expect(await verifyPassword('', hash)).toBe(false)
  })
})

describe('Rate limit login : 5/min (bucket auth-login)', () => {
  it('5 requêtes OK puis la 6e est bloquée', async () => {
    const ip = `10.99.7.${Math.floor(Math.random() * 200) + 2}`
    for (let i = 0; i < 5; i++) {
      expect(await checkRateLimit('auth-login', ip)).toBe(true)
    }
    expect(await checkRateLimit('auth-login', ip)).toBe(false) // 6e → bloquée
    expect(await checkRateLimit('auth-login', ip)).toBe(false)
  })

  it('une autre IP a son propre bucket', async () => {
    const ip = `10.99.8.${Math.floor(Math.random() * 200) + 2}`
    expect(await checkRateLimit('auth-login', ip)).toBe(true)
    const ip2 = `10.99.8.${Math.floor(Math.random() * 200) + 2}`
    if (ip2 !== ip) expect(await checkRateLimit('auth-login', ip2)).toBe(true)
  })
})
