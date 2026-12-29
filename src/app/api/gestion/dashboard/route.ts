/** API Dashboard staff Phase 2 : 1 appel → { kpis, chart, tasks, toProcess } (§3.4). */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { getDashboardData } from '@/lib/hpp-dashboard'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  const isAdmin = g.session.role === 'ADMIN'
  const data = await getDashboardData(g.session.sub, isAdmin)
  return NextResponse.json(data)
}
