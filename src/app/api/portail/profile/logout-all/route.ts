/** Portail : déconnexion globale — tokenVersion++ + révocation de tous les refresh tokens. */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function POST() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: g.session.session.sub }, data: { tokenVersion: { increment: 1 } } })
      await tx.refreshToken.updateMany({
        where: { userId: g.session.session.sub, scope: 'PORTAIL', revokedAt: null },
        data: { revokedAt: new Date() },
      })
    })
    await writeAuditLog({
      actorId: g.session.session.sub, actorRole: 'CLIENT', action: 'LOGOUT_ALL',
      entity: 'User', entityId: g.session.session.sub,
    })
    return NextResponse.json({ ok: true, message: 'Toutes les sessions ont été déconnectées.' })
  } catch (e) {
    return errorResponse(e)
  }
}
