/** Staff : notifications in-app du compte staff (GET + PATCH marquage lu). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  const items = await db.notification.findMany({
    where: { userId: g.session.sub, channel: 'IN_APP' },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  const unread = items.filter((n) => !n.readAt).length
  return NextResponse.json({ items, unread })
}

const patchSchema = z.object({ id: z.string().optional(), all: z.boolean().optional() })

export async function PATCH(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
    const where = parsed.data.all
      ? { userId: g.session.sub, readAt: null }
      : { userId: g.session.sub, id: parsed.data.id ?? '' }
    await db.notification.updateMany({ where, data: { readAt: new Date() } })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
