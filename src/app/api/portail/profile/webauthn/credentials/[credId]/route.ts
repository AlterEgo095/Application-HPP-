/** WebAuthn (Phase 6.5) — retrait d'un credential. Strict ownership : hors périmètre → 403 + audit. */
import { NextResponse, type NextRequest } from 'next/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { removeCredential } from '@/lib/hpp-webauthn'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ credId: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { credId } = await ctx.params
    const removed = await removeCredential(g.session.session.sub, credId)
    if (!removed) {
      const exists = await (await import('@/lib/db')).db.webAuthnCredential.findUnique({ where: { id: credId }, select: { userId: true } })
      if (!exists) return NextResponse.json({ error: 'NOT_FOUND', message: 'Clé introuvable' }, { status: 404 })
      await writeAuditLog({
        actorId: g.session.session.sub, actorRole: 'CLIENT', action: 'SCOPE_VIOLATION',
        entity: 'WebAuthnCredential', entityId: credId, meta: { reason: 'cross-user' },
      })
      return NextResponse.json({ error: 'FORBIDDEN', message: 'Accès refusé' }, { status: 403 })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
