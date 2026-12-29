/**
 * Phase 8H-2 — GET /api/gestion/calendar?from=<ISO>&to=<ISO>
 * Événements calendrier (FollowUp + MassMessage MEETING) entre 2 dates.
 *
 * Sécurité :
 * - withGestion(['ADMIN','COMMERCIAL','OPERATIONS']) — tout le staff
 * - RBAC scopé côté service : ADMIN global · autres → assigneeId = userId
 * - Rate limit gestion-calendar 30/min/user (navigation calendrier)
 * - Validation zod stricte : dates ISO 8601 · range ≤ 90 jours (400)
 * - Lecture pure — pas d'audit (convention plateforme)
 * - 0 PII : clientId seulement, jamais email/téléphone
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { getCalendarEvents } from '@/lib/hpp-calendar'

export const dynamic = 'force-dynamic'

const querySchema = z
  .object({
    from: z.string().datetime({ offset: true }).or(z.string().datetime()),
    to: z.string().datetime({ offset: true }).or(z.string().datetime()),
  })
  .refine((d) => new Date(d.from).getTime() <= new Date(d.to).getTime(), { message: 'from doit être ≤ to' })

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL', 'OPERATIONS'])
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('gestion-calendar', g.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    const sp = req.nextUrl.searchParams
    const parsed = querySchema.safeParse({ from: sp.get('from') ?? '', to: sp.get('to') ?? '' })
    if (!parsed.success) {
      return NextResponse.json({ error: 'Dates invalides (ISO 8601 requis)', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const from = new Date(parsed.data.from)
    const to = new Date(parsed.data.to)
    if (to.getTime() - from.getTime() > 90 * 86400_000) {
      return NextResponse.json({ error: 'RANGE_TOO_LARGE' }, { status: 400 })
    }
    const events = await getCalendarEvents(from, to, g.session.sub, g.session.role)
    return NextResponse.json({ events })
  } catch (e) {
    if (e instanceof Error && e.message === 'RANGE_TOO_LARGE') {
      return NextResponse.json({ error: 'RANGE_TOO_LARGE' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
  }
}
