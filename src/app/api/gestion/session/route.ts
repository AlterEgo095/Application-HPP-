/**
 * Phase 8F-2 — Session staff courante (role + sub) pour la détection RBAC UI.
 * GET : tout staff (withGestion). 0 donnée sensible — l'équivalent du JWT
 * session déjà présent dans les cookies, sérialisé pour les composants client.
 */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  return NextResponse.json({ sub: g.session.sub, role: g.session.role })
}
