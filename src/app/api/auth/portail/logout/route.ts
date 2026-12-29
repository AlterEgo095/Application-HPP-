/** Logout (scope par query) : invalide sessions + revoke refresh du scope.
 * ?global=1 → logout global : incrémente tokenVersion (tous les JWT émis deviennent invalides). */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getSession, clearSessionCookies, type Scope } from '@/lib/hpp-auth'
import { writeAuditLog } from '@/lib/hpp-audit'

export async function POST(req: NextRequest) {
  const scope: Scope = req.nextUrl.searchParams.get('scope') === 'gestion' ? 'GESTION' : 'PORTAIL'
  const globalLogout = req.nextUrl.searchParams.get('global') === '1'
  const session = await getSession(scope)
  if (session) {
    await db.refreshToken.updateMany({
      where: { userId: session.sub, scope, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    if (globalLogout) {
      await db.user.update({
        where: { id: session.sub },
        data: { tokenVersion: { increment: 1 } },
      })
      await writeAuditLog({
        actorId: session.sub,
        actorRole: session.role,
        action: 'LOGOUT_GLOBAL',
        entity: 'USER',
        entityId: session.sub,
      })
    } else {
      await writeAuditLog({ actorId: session.sub, actorRole: session.role, action: 'LOGOUT', entity: 'USER', entityId: session.sub })
    }
  }
  await clearSessionCookies(scope)
  return NextResponse.json({ ok: true, global: globalLogout })
}
