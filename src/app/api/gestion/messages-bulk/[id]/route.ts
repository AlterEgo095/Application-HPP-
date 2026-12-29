/** Phase 8C — GET /api/gestion/messages-bulk/[id] : détail d'un envoi groupé. */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { getMassMessageById } from '@/lib/hpp-mass-message'

export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { id } = await params
  const msg = await getMassMessageById(id)
  if (!msg) return NextResponse.json({ error: 'Message introuvable' }, { status: 404 })
  return NextResponse.json({ item: msg })
}
