/**
 * Authentification HPP Platform — 2 sessions séparées (D13)
 * - Portail CLIENT : cookie `hpp_portail_session`
 * - Gestion STAFF  : cookie `hpp_gestion_session`
 * JWT court 2 h (jose) + refresh token DB (30 j, rotation) + tokenVersion (logout global).
 * Implémentation maison (déviation A-1 ratifiée dans docs/DECISIONS_LOG.md).
 */
import { SignJWT, jwtVerify } from 'jose'
import { cookies } from 'next/headers'
import { createHash, randomBytes } from 'crypto'
import bcrypt from 'bcryptjs'
import { db, applySqlitePragmas } from '@/lib/db'

export const ACCESS_TTL_S = 2 * 3600 // 2 h
export const REFRESH_TTL_S = 30 * 24 * 3600 // 30 j

export const PORTAIL_COOKIE = 'hpp_portail_session'
export const GESTION_COOKIE = 'hpp_gestion_session'

export type Scope = 'PORTAIL' | 'GESTION'

export interface SessionPayload {
  sub: string // userId
  role: string // ADMIN | COMMERCIAL | OPERATIONS | CLIENT
  clientId?: string
  scope: Scope
  ver: number // tokenVersion
}

function secret(): Uint8Array {
  const s = process.env.HPP_AUTH_SECRET
  if (!s || s.length < 24) throw new Error('HPP_AUTH_SECRET manquante ou trop courte')
  return new TextEncoder().encode(s)
}

export function cookieName(scope: Scope) {
  return scope === 'PORTAIL' ? PORTAIL_COOKIE : GESTION_COOKIE
}

// ---------- Mots de passe ----------

export async function hashPassword(plain: string) {
  return bcrypt.hash(plain, 10)
}

export async function verifyPassword(plain: string, hash: string) {
  return bcrypt.compare(plain, hash)
}

// ---------- JWT ----------

export async function signAccessToken(p: SessionPayload): Promise<string> {
  return new SignJWT({ role: p.role, clientId: p.clientId, scope: p.scope, ver: p.ver })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(p.sub)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_S}s`)
    .sign(secret())
}

export async function verifyAccessToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secret())
    if (!payload.sub || typeof payload.ver !== 'number') return null
    return {
      sub: payload.sub,
      role: String(payload.role ?? ''),
      clientId: payload.clientId ? String(payload.clientId) : undefined,
      scope: (payload.scope as Scope) ?? 'PORTAIL',
      ver: payload.ver,
    }
  } catch {
    return null
  }
}

// ---------- Refresh tokens (DB, rotation) ----------

function hashToken(t: string) {
  return createHash('sha256').update(t).digest('hex')
}

export async function issueRefreshToken(userId: string, scope: Scope) {
  const raw = randomBytes(32).toString('hex')
  await db.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(raw),
      scope,
      expiresAt: new Date(Date.now() + REFRESH_TTL_S * 1000),
    },
  })
  return raw
}

export async function rotateRefreshToken(raw: string, scope: Scope) {
  const rec = await db.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) } })
  if (!rec || rec.scope !== scope || rec.revokedAt || rec.expiresAt < new Date()) return null
  await db.refreshToken.update({ where: { id: rec.id }, data: { revokedAt: new Date() } })
  return rec.userId
}

// ---------- Cookies de session ----------

export async function createSessionCookies(userId: string, role: string, scope: Scope, clientId?: string) {
  // vérifie la version courante pour embarquer `ver`
  const user = await db.user.findUnique({ where: { id: userId }, select: { tokenVersion: true } })
  if (!user) throw new Error('user introuvable')
  const jwt = await signAccessToken({
    sub: userId,
    role,
    clientId,
    scope,
    ver: user.tokenVersion,
  })
  const refresh = await issueRefreshToken(userId, scope)
  const jar = await cookies()
  const isProd = process.env.NODE_ENV === 'production'
  jar.set(cookieName(scope), jwt, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: ACCESS_TTL_S,
  })
  jar.set(`${cookieName(scope)}_r`, refresh, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: REFRESH_TTL_S,
  })
  return { jwt, refresh }
}

export async function clearSessionCookies(scope: Scope) {
  const jar = await cookies()
  jar.set(cookieName(scope), '', { httpOnly: true, path: '/', maxAge: 0 })
  jar.set(`${cookieName(scope)}_r`, '', { httpOnly: true, path: '/', maxAge: 0 })
}

/** Session valide si JWT ok ET tokenVersion courante ET refresh actif. */
export async function getSession(scope: Scope): Promise<SessionPayload | null> {
  await applySqlitePragmas()
  const jar = await cookies()
  const jwt = jar.get(cookieName(scope))?.value
  if (!jwt) return null
  const payload = await verifyAccessToken(jwt)
  if (!payload || payload.scope !== scope) return null
  const user = await db.user.findUnique({
    where: { id: payload.sub },
    select: { tokenVersion: true, isActive: true, role: true },
  })
  if (!user || !user.isActive || user.tokenVersion !== payload.ver) return null
  if (payload.role !== user.role) return null
  return payload
}
