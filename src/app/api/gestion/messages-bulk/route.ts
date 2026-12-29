/** Phase 8C — GET /api/gestion/messages-bulk : liste paginée des envois groupés.
 *  RBAC : ADMIN + COMMERCIAL uniquement (interdit : OPERATIONS → 403). */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { listMassMessages, MASS_CATEGORIES, type MassCategory } from '@/lib/hpp-mass-message'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const url = new URL(req.url)
  const page = Number(url.searchParams.get('page') ?? '1')
  const categoryParam = url.searchParams.get('category')
  const category = categoryParam && (MASS_CATEGORIES as readonly string[]).includes(categoryParam) ? (categoryParam as MassCategory) : undefined
  const data = await listMassMessages({ page, category, pageSize: 20 })
  return NextResponse.json({ ...data })
}
