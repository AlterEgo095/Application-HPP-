/** Refresh de session (rotation du refresh token, D13). POST ?scope=portail|gestion */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { rotateRefreshToken, createSessionCookies, clearSessionCookies, type Scope } from '@/lib/hpp-auth'

export async function POST(req: NextRequest) {
  const scope: Scope = req.nextUrl.searchParams.get('scope') === 'gestion' ? 'GESTION' : 'PORTAIL'
  const raw = req.cookies.get(`${scope === 'GESTION' ? 'hpp_gestion_session' : 'hpp_portail_session'}_r`)?.value
  if (!raw) return NextResponse.json({ error: 'Pas de refresh token' }, { status: 401 })
  const userId = await rotateRefreshToken(raw, scope)
  if (!userId) {
    await clearSessionCookies(scope)
    return NextResponse.json({ error: 'Refresh token invalide ou expiré' }, { status: 401 })
  }
  const user = await db.user.findUnique({ where: { id: userId }, include: { client: true } })
  if (!user || !user.isActive) {
    await clearSessionCookies(scope)
    return NextResponse.json({ error: 'Compte inactif' }, { status: 401 })
  }
  if (scope === 'PORTAIL' && (!user.client || user.client.status !== 'ACTIVE')) {
    await clearSessionCookies(scope)
    return NextResponse.json({ error: 'Compte client non actif' }, { status: 403 })
  }
  await createSessionCookies(user.id, user.role, scope, user.clientId ?? undefined)
  return NextResponse.json({ ok: true })
}
