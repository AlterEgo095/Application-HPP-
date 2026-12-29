/** Portail : profil enrichi — infos compte + sessions actives (refresh tokens vivants). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const client = await db.client.findUnique({ where: { id: g.session.clientId } })
    const sessions = await db.refreshToken.findMany({
      where: { userId: g.session.session.sub, scope: 'PORTAIL', revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, scope: true, createdAt: true, expiresAt: true },
    })
    return NextResponse.json({
      client: client
        ? {
            name: client.name,
            email: client.email,
            phone: client.phone,
            city: client.city,
            country: client.country,
            createdAt: client.createdAt,
          }
        : null,
      tokenVersion: g.session.session.ver,
      sessions,
    })
  } catch (e) {
    return errorResponse(e)
  }
}
