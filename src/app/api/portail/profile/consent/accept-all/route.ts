/**
 * Phase 8D-1 (D-P8D-1=A) — POST : tout accepter (4 finalités en 1 transaction).
 * Aucun pré-cochage ailleurs : ce bouton EST l'opt-in explicite global.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { acceptAllConsents } from '@/lib/hpp-consent'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const consents = await acceptAllConsents(g.session.session.sub, {
      ip: g.ip,
      userAgent: req.headers.get('user-agent') ?? undefined,
      actorRole: g.session.session.role,
    })
    return NextResponse.json({ ok: true, consents })
  } catch (e) {
    return errorResponse(e)
  }
}
