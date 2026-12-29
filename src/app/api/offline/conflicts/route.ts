/** Phase 6.5 (D19) — journalisation des conflits offline (last-write-wins, serveur gagne). */
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withAnySession } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'

export const dynamic = 'force-dynamic'

const schema = z.object({
  mutationType: z.string().max(60),
  url: z.string().max(500),
  reason: z.string().max(120),
  status: z.number().int().optional(),
  createdAt: z.number().optional(),
  retries: z.number().int().optional(),
})

export async function POST(req: NextRequest) {
  const g = await withAnySession()
  if (!g.ok) return g.res
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
    await writeAuditLog({
      actorId: g.session.session.sub,
      actorRole: g.session.session.role,
      action: 'OFFLINE_CONFLICT',
      entity: 'OfflineMutation',
      meta: { ...parsed.data },
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
