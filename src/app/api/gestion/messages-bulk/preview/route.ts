/** Phase 8C — POST /api/gestion/messages-bulk/preview : count + sample 5 + estimé delivery.
 *  Preview OBLIGATOIRE avant send (interdit 8C). Rate limit 5/min/user (D-P8C-5). */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { previewMassMessage, massMessageInputSchema, massErrorRes } from '@/lib/hpp-mass-message'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const parsed = massMessageInputSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Requête invalide', code: 'INVALID_INPUT', details: { issues: parsed.error.issues } }, { status: 400 })
  }
  try {
    const preview = await previewMassMessage(parsed.data, { rateLimitKey: g.session.sub })
    return NextResponse.json({ ok: true, preview })
  } catch (err) {
    const mapped = massErrorRes(err)
    return NextResponse.json(mapped.body, { status: mapped.status })
  }
}
