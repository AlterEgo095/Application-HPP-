/** WebAuthn (Phase 6.5) — liste des credentials biométriques du user connecté. */
import { NextResponse, type NextRequest } from 'next/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { listCredentials } from '@/lib/hpp-webauthn'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const items = await listCredentials(g.session.session.sub)
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}
