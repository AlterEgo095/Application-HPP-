/** Liste staff allégée (Phase 2) — pour les pickers d'assignation (tous rôles staff). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  const items = await db.user.findMany({
    where: { role: { in: ['ADMIN', 'COMMERCIAL', 'OPERATIONS'] }, isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, role: true },
  })
  return NextResponse.json({ items })
}
