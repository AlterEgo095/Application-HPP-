/** Portail : changement de mot de passe — ancien requis + tokenVersion++ (logout global). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { hashPassword, verifyPassword } from '@/lib/hpp-auth'

export const dynamic = 'force-dynamic'

const schema = z.object({
  current: z.string().min(1),
  next: z.string().min(10).max(72),
})

export async function POST(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Le nouveau mot de passe doit faire au moins 10 caractères' }, { status: 400 })

    const user = await db.user.findUnique({ where: { id: g.session.session.sub }, select: { id: true, passwordHash: true } })
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'Compte introuvable')
    const ok = await verifyPassword(parsed.data.current, user.passwordHash)
    if (!ok) {
      await writeAuditLog({
        actorId: user.id, actorRole: 'CLIENT', action: 'PASSWORD_CHANGE_FAILED',
        entity: 'User', entityId: user.id,
      })
      return NextResponse.json({ error: 'Mot de passe actuel incorrect' }, { status: 403 })
    }

    const passwordHash = await hashPassword(parsed.data.next)
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, tokenVersion: { increment: 1 } } })
      // révoque TOUS les refresh tokens (toutes sessions invalidées)
      await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } })
    })

    await writeAuditLog({
      actorId: user.id, actorRole: 'CLIENT', action: 'PASSWORD_CHANGE',
      entity: 'User', entityId: user.id, meta: { tokenVersion: g.session.session.ver + 1 },
    })
    return NextResponse.json({ ok: true, message: 'Mot de passe modifié. Reconnectez-vous.' })
  } catch (e) {
    return errorResponse(e)
  }
}
