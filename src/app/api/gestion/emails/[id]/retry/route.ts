/**
 * Phase 8G-1 (restauration FS) — Retry manuel d'un email en file (D-P8G-6=A).
 *
 * POST : reset du row (PENDING, error null, retryCount 0) puis sendEmailLog.
 * ADMIN uniquement (COMMERCIAL/OPERATIONS → 403 automatique via withGestion).
 * Erreurs : 404 EMAIL_NOT_FOUND (row inconnu) · 400 ALREADY_SENT (déjà envoyé).
 * Audit EMAIL_RETRY — metadata only (result du send, jamais le body).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { sendEmailLog } from '@/lib/hpp-mailer'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const row = await db.emailLog.findUnique({ where: { id }, select: { id: true, status: true } })
    if (!row) throw new HttpError(404, 'EMAIL_NOT_FOUND', 'Email introuvable')
    if (row.status === 'SENT') throw new HttpError(400, 'ALREADY_SENT', 'Email déjà envoyé')
    await db.emailLog.update({ where: { id }, data: { status: 'PENDING', error: null, retryCount: 0 } })
    const r = await sendEmailLog(id)
    await writeAuditLog({
      actorId: g.session.sub,
      actorRole: g.session.role,
      action: 'EMAIL_RETRY',
      entity: 'EmailLog',
      entityId: id,
      meta: { result: r.status },
    })
    return NextResponse.json({ ok: true, status: r.status })
  } catch (e) {
    return errorResponse(e)
  }
}
