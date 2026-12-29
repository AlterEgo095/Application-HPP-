/** WebAuthn (Phase 6.5) — émission des options d'enrôlement biométrique (auth CLIENT). */
import { NextResponse, type NextRequest } from 'next/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { generateRegisterOptions } from '@/lib/hpp-webauthn'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function POST(_req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const user = await db.user.findUnique({
      where: { id: g.session.session.sub },
      select: { id: true, email: true, isActive: true },
    })
    if (!user || !user.isActive) throw new HttpError(401, 'AUTH_REQUIRED', 'Session invalide')
    const options = await generateRegisterOptions(user)
    return NextResponse.json(options)
  } catch (e) {
    return errorResponse(e)
  }
}
