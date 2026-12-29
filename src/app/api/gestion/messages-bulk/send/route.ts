/** Phase 8C — POST /api/gestion/messages-bulk/send : envoi groupé atomique.
 *  Re-check count obligatoire (expectedCount de la preview) — drift => 400 COUNT_DRIFT.
 *  Rate limit 5/min/user dans le service. Audit MASS_MESSAGE_SENT systématique. */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { sendMassMessage, massErrorRes } from '@/lib/hpp-mass-message'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) {
    return NextResponse.json({ error: 'Requête invalide', code: 'INVALID_INPUT' }, { status: 400 })
  }
  const expectedCount = typeof body.expectedCount === 'number' ? body.expectedCount : undefined
  try {
    const result = await sendMassMessage(body, { id: g.session.sub, role: g.session.role }, { expectedCount })
    return NextResponse.json({ ok: true, result })
  } catch (err) {
    const mapped = massErrorRes(err)
    return NextResponse.json(mapped.body, { status: mapped.status })
  }
}
