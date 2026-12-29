/** Push (Phase 6.5, D18) — enregistrement d'une subscription Web Push (CLIENT ou STAFF). */
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { withAnySession } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { writeAuditLog } from '@/lib/hpp-audit'
import { deviceLabel } from '@/lib/hpp-webauthn'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

const schema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
  device: z.string().max(120).optional(),
})

export async function POST(req: NextRequest) {
  const g = await withAnySession()
  if (!g.ok) return g.res
  try {
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Subscription invalide' }, { status: 400 })
    const { endpoint, keys, device } = parsed.data

    // Upsert par endpoint (unique) — l'endpoint peut être ré-enregistré (nouvelles clés)
    const sub = await db.pushSubscription.upsert({
      where: { endpoint },
      create: {
        userId: g.session.session.sub,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        device: device ?? deviceLabel(req.headers.get('user-agent')),
        lastSeenAt: new Date(),
      },
      update: {
        userId: g.session.session.sub, // re-claim si l'appareil a changé de compte
        p256dh: keys.p256dh,
        auth: keys.auth,
        lastSeenAt: new Date(),
      },
    })
    await writeAuditLog({
      actorId: g.session.session.sub, actorRole: g.session.session.role, action: 'PUSH_SUBSCRIBED',
      entity: 'PushSubscription', entityId: sub.id, meta: { device: sub.device, scope: g.session.scope },
    })
    return NextResponse.json({ ok: true, id: sub.id }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
