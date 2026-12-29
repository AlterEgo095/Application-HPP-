/**
 * Staff (GESTION) — changement de mot de passe self-service (W-1).
 * Cas d'usage : la direction reçoit un mot de passe temporaire (créé via
 * POST /api/gestion/users) et doit le changer immédiatement.
 * Comportement identique au portail (/api/portail/profile/password) :
 * vérif de l'ancien + tokenVersion++ + révocation des refresh tokens en UNE
 * transaction → toutes les sessions sont invalidées (reconnexion requise).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { HttpError, errorResponse } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { hashPassword, verifyPassword } from '@/lib/hpp-auth'
import { clientIp } from '@/lib/hpp-rate-limit'

export const dynamic = 'force-dynamic'

const schema = z.object({
  current: z.string().min(1),
  next: z.string().min(10).max(72),
})

export async function POST(req: NextRequest) {
  const g = await withGestion() // sans roles → tout rôle staff (ADMIN / COMMERCIAL / OPERATIONS)
  if (!g.ok) return g.res
  try {
    const ip = clientIp(req)
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Le nouveau mot de passe doit faire au moins 10 caractères' }, { status: 400 })

    const user = await db.user.findUnique({ where: { id: g.session.sub }, select: { id: true, passwordHash: true } })
    if (!user) throw new HttpError(404, 'NOT_FOUND', 'Compte introuvable')

    // Vérification du mot de passe actuel (aucune valeur de mot de passe ne circule dans l'audit ni les logs)
    const ok = await verifyPassword(parsed.data.current, user.passwordHash)
    if (!ok) {
      await writeAuditLog({
        actorId: user.id,
        actorRole: g.session.role,
        action: 'PASSWORD_CHANGE_FAILED',
        entity: 'USER',
        entityId: user.id,
        meta: { reason: 'current_password_mismatch' },
        ip,
      })
      return NextResponse.json({ error: 'Mot de passe actuel incorrect.' }, { status: 400 })
    }

    const passwordHash = await hashPassword(parsed.data.next)
    // UNE transaction atomique : nouveau hash + tokenVersion++ (logout global).
    // NB : tokenVersion++ invalide AUSSI la session courante (le JWT embarque
    // l'ancienne version) — même comportement que /api/portail/profile/password.
    const newTokenVersion = await db.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      })
      // révoque TOUS les refresh tokens actifs (toutes sessions invalidées)
      await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } })
      return updated.tokenVersion
    })

    // Audit SANS aucune valeur de mot de passe (ni clair, ni hash)
    await writeAuditLog({
      actorId: user.id,
      actorRole: g.session.role,
      action: 'PASSWORD_CHANGE',
      entity: 'USER',
      entityId: user.id,
      meta: { tokenVersion: newTokenVersion },
      ip,
    })
    return NextResponse.json({ ok: true, message: 'Mot de passe modifié. Reconnectez-vous.' })
  } catch (e) {
    return errorResponse(e)
  }
}
