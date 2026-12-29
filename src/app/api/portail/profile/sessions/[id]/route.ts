/** Portail : révoquer UNE session (refresh token) — ownership strict. */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const token = await db.refreshToken.findFirst({
      where: { id, userId: g.session.session.sub, scope: 'PORTAIL' },
    })
    if (!token) throw new HttpError(403, 'FORBIDDEN', 'Session introuvable ou accès refusé')
    await db.refreshToken.update({ where: { id }, data: { revokedAt: new Date() } })
    await writeAuditLog({
      actorId: g.session.session.sub, actorRole: 'CLIENT', action: 'SESSION_REVOKE',
      entity: 'RefreshToken', entityId: id,
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
