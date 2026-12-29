/**
 * Phase 8D-1 (D-P8D-1=A) — POST : tout refuser (preuve de refus horodatée ×4
 * + purge des données déjà collectées). Le refus ne retire AUCUNE fonction de
 * base (aucune perte de service).
 */
import { NextRequest, NextResponse } from 'next/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { refuseAllConsents } from '@/lib/hpp-consent'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const consents = await refuseAllConsents(g.session.session.sub, {
      ip: g.ip,
      userAgent: req.headers.get('user-agent') ?? undefined,
      actorRole: g.session.session.role,
    })
    return NextResponse.json({ ok: true, consents })
  } catch (e) {
    return errorResponse(e)
  }
}
