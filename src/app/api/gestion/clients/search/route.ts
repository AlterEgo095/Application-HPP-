/**
 * Phase 8F-3 — Recherche clients FTS5 (D-P8F-1) : GET /api/gestion/clients/search?q=…
 * Tout staff. FTS5 natif + fallback LIKE automatique (traçabilité `source`).
 * La liste /api/gestion/clients conserve son comportement historique (LIKE) —
 * 0 régression ; ce endpoint est la voie FTS5 (rank BM25, accents rabotés).
 * Sécurité : sanitization MATCH obligatoire (hpp-fts.sanitizeFtsQuery) —
 * l'input utilisateur n'atteint jamais FTS5 brut.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { searchClientsFTS } from '@/lib/hpp-fts'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const q = (req.nextUrl.searchParams.get('q') ?? '').slice(0, 200)
    const limitRaw = Number(req.nextUrl.searchParams.get('limit') ?? '20')
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 50) : 20
    const result = await searchClientsFTS(q, { limit })
    return NextResponse.json({ ok: true, query: q, ...result })
  } catch (e) {
    return errorResponse(e)
  }
}
