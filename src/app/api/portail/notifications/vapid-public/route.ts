/** Push (Phase 6.5, D18) — clé publique VAPID pour navigator.pushManager.subscribe. */
import { NextResponse, type NextRequest } from 'next/server'
import { withAnySession } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest) {
  const g = await withAnySession()
  if (!g.ok) return g.res
  try {
    const publicKey = process.env.HPP_VAPID_PUBLIC
    if (!publicKey) return NextResponse.json({ error: 'VAPID_NOT_CONFIGURED' }, { status: 500 })
    return NextResponse.json({ publicKey })
  } catch (e) {
    return errorResponse(e)
  }
}
