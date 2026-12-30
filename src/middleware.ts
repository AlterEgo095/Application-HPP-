/**
 * Middleware HPP Platform (edge) :
 * - X-Request-Id sur toutes les réponses (D10)
 * - Garde de routage : /portail/* → cookie portail (CLIENT), /gestion/* → cookie gestion (STAFF)
 *   (la vérification complète des rôles/version reste faite côté handlers API, défense en profondeur).
 * - 8J-sécurité : pages protégées et réponses d'auth toujours `Cache-Control: no-store` ;
 *   les layouts /gestion et /portail revalident la session en DB (tokenVersion, isActive).
 */
import { NextResponse, type NextRequest } from 'next/server'
import { jwtVerify } from 'jose'

const PORTAIL_COOKIE = 'hpp_portail_session'
const GESTION_COOKIE = 'hpp_gestion_session'

const STAFF_ROLES = ['ADMIN', 'COMMERCIAL', 'OPERATIONS']

async function readSession(request: NextRequest, cookie: string) {
  const token = request.cookies.get(cookie)?.value
  if (!token) return null
  const secret = process.env.HPP_AUTH_SECRET
  if (!secret) return null
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret))
    return payload as { sub: string; role: string; scope: string; ver: number }
  } catch {
    return null
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  const requestId = crypto.randomUUID()

  // --- Phase 6.5 (D20) : routes WebAuthn publiques (login biométrique, AVANT auth) ---
  // Ces endpoints font leur propre rate limit (5/min/IP) + vérification challenge/signature.
  const PUBLIC_WEBAUTHN = [
    '/api/portail/profile/webauthn/login/options',
    '/api/portail/profile/webauthn/login/verify',
  ]
  if (PUBLIC_WEBAUTHN.includes(pathname)) {
    const res = NextResponse.next()
    res.headers.set('X-Request-Id', requestId)
    return res
  }

  // --- Pages protégées (toujours `no-store` : jamais de cache navigateur/intermédiaire) ---
  if (pathname.startsWith('/portail') || pathname.startsWith('/gestion')) {
    const isGestionPage = pathname.startsWith('/gestion')
    const s = await readSession(request, isGestionPage ? GESTION_COOKIE : PORTAIL_COOKIE)
    const allowed = isGestionPage
      ? !!s && s.scope === 'GESTION' && STAFF_ROLES.includes(s.role)
      : !!s && s.scope === 'PORTAIL' && s.role === 'CLIENT'
    if (!allowed) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      url.search = isGestionPage
        ? `?next=${encodeURIComponent(pathname)}&scope=gestion`
        : `?next=${encodeURIComponent(pathname)}`
      const res = NextResponse.redirect(url)
      res.headers.set('Cache-Control', 'private, no-store, max-age=0')
      res.headers.set('X-Request-Id', requestId)
      return res
    }
    const res = NextResponse.next()
    res.headers.set('Cache-Control', 'private, no-store, max-age=0')
    res.headers.set('X-Request-Id', requestId)
    return res
  }

  // --- API protégées : présence de session seulement (rôles précis dans handlers) ---
  if (pathname.startsWith('/api/portail') || pathname.startsWith('/api/gestion')) {
    const isGestion = pathname.startsWith('/api/gestion')
    const s = await readSession(request, isGestion ? GESTION_COOKIE : PORTAIL_COOKIE)
    if (!s) {
      // Session dans l'AUTRE scope ? → 403 (identifié mais mauvais espace), sinon 401
      const other = await readSession(request, isGestion ? PORTAIL_COOKIE : GESTION_COOKIE)
      const res = NextResponse.json(
        { error: other ? 'Accès refusé' : 'Authentification requise' },
        { status: other ? 403 : 401 },
      )
      res.headers.set('Cache-Control', 'no-store')
      res.headers.set('X-Request-Id', requestId)
      return res
    }
    if ((isGestion && !STAFF_ROLES.includes(s.role)) || (!isGestion && s.role !== 'CLIENT')) {
      const res = NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
      res.headers.set('Cache-Control', 'no-store')
      res.headers.set('X-Request-Id', requestId)
      return res
    }
  }

  const res = NextResponse.next()
  res.headers.set('X-Request-Id', requestId)
  return res
}

export const config = {
  matcher: ['/portail/:path*', '/gestion/:path*', '/api/portail/:path*', '/api/gestion/:path*'],
}
