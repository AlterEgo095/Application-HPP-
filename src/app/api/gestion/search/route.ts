/**
 * Phase 8G-2 (restauration) — Recherche globale ⌘K.
 *
 * GET /api/gestion/search?q=<requête>&audit=true
 * - withGestion() : tout staff (ADMIN / COMMERCIAL / OPERATIONS) — le scoping
 *   par rôle est appliqué dans la lib (CATEGORY_BY_ROLE + portefeuille assigné).
 * - rate limit `gestion-search` 20/min/user (Phase 8G, bucket pré-existant).
 * - `audit=true` : ADMIN uniquement — non-ADMIN → 403.
 * - q borné à 100 caractères (400 au-delà).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { globalSearch } from '@/lib/hpp-search'

export const dynamic = 'force-dynamic'

const qSchema = z.string().max(100)

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('gestion-search', g.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }

    const parsed = qSchema.safeParse(req.nextUrl.searchParams.get('q') ?? '')
    if (!parsed.success) {
      throw new HttpError(400, 'INVALID_QUERY', 'Requête invalide (q : 100 caractères maximum)')
    }
    const wantsAudit = req.nextUrl.searchParams.get('audit') === 'true'
    if (wantsAudit && g.session.role !== 'ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'Recherche d\u2019audit réservée au rôle ADMIN')
    }

    const result = await globalSearch(parsed.data, g.session.role, g.session.sub, { audit: wantsAudit })
    return NextResponse.json(result)
  } catch (e) {
    return errorResponse(e)
  }
}
