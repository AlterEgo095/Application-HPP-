/** Transition de statut pipeline (Phase 2 §3.3) — machine stricte validée serveur (interdit 19). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { validateTransition } from '@/lib/hpp-pipeline-transitions'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({
  from: z.enum(['NEW', 'TRIAGED', 'CONVERTED', 'ARCHIVED']),
  to: z.enum(['NEW', 'TRIAGED', 'CONVERTED', 'ARCHIVED']),
  reason: z.string().max(500).optional(),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await ctx.params
  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Requête invalide', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  const { from, to, reason } = parsed.data

  const qr = await db.quoteRequest.findUnique({ where: { id } })
  if (!qr) return NextResponse.json({ error: 'Demande introuvable' }, { status: 404 })

  // Conflit d'état : la demande a changé depuis l'affichage du client.
  if (qr.status !== from) {
    return NextResponse.json({ error: 'INVALID_TRANSITION', message: `Statut actuel ${qr.status} ≠ ${from} envoyé — rechargez le pipeline` }, { status: 409 })
  }
  const check = validateTransition(from, to)
  if (!check.ok) {
    return NextResponse.json({ error: 'INVALID_TRANSITION', message: check.message, details: { from, to } }, { status: 400 })
  }

  const data: Record<string, unknown> = { status: to }
  if (to === 'ARCHIVED') data.archivedReason = reason ?? null
  await db.quoteRequest.update({ where: { id }, data })

  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role,
    action: to === 'TRIAGED' ? 'QUOTEREQUEST_TRIAGED' : to === 'ARCHIVED' ? 'QUOTEREQUEST_ARCHIVED' : 'PIPELINE_TRANSITION',
    entity: 'QuoteRequest', entityId: id, ip: g.ip, meta: { from, to, reason },
  })
  return NextResponse.json({ ok: true, status: to })
}
