/**
 * Phase 6 §4.1 — Force logout (ADMIN only) : invalide toutes les sessions du
 * compte cible (tokenVersion++ + révocation de tous ses refresh tokens) + audit.
 * Cas d'usage : compte compromis, staff quittant l'entreprise, réinitialisation.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const target = await db.user.findUnique({ where: { id }, select: { id: true, name: true, email: true, role: true, isActive: true } })
    if (!target) throw new HttpError(404, 'NOT_FOUND', 'Utilisateur introuvable')

    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { tokenVersion: { increment: 1 } } })
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } })
    })

    await writeAuditLog({
      actorId: g.session.sub,
      actorRole: 'ADMIN',
      action: 'FORCE_LOGOUT',
      entity: 'USER',
      entityId: id,
      meta: { targetEmail: target.email, targetRole: target.role },
    })
    return NextResponse.json({ ok: true, message: `Toutes les sessions de ${target.name} ont été invalidées.` })
  } catch (e) {
    return errorResponse(e)
  }
}
