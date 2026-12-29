/** Portail : notifications in-app + marquage lu. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withClientScope } from '@/lib/hpp-rbac'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  const items = await db.notification.findMany({
    where: { clientId: g.session.clientId, channel: 'IN_APP' },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  const unread = items.filter((n) => !n.readAt).length
  return NextResponse.json({ items, unread })
}

const patchSchema = z.object({ id: z.string().optional(), all: z.boolean().optional() })

export async function PATCH(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
  const where = parsed.data.all
    ? { clientId: g.session.clientId, readAt: null }
    : { clientId: g.session.clientId, id: parsed.data.id ?? '' }
  await db.notification.updateMany({ where, data: { readAt: new Date() } })
  return NextResponse.json({ ok: true })
}
