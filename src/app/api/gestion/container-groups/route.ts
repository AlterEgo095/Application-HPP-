/**
 * Phase 8B-2 — API groupages : liste + création (référence GRP-YYYY-NNNN).
 * GET : tout staff (includeArchived=1 pour l'historique) · POST : ADMIN + OPERATIONS.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { createGroup, listGroups } from '@/lib/hpp-containers'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const items = await listGroups({
      status: sp.get('status') ?? undefined,
      includeArchived: sp.get('includeArchived') === '1',
      q: sp.get('q') ?? undefined,
    })
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}

const createSchema = z.object({
  name: z.string().min(3).max(120),
  containerId: z.string().max(64).optional().nullable(),
  type: z.enum(['FCL', 'LCL', 'GROUPAGE']).optional(),
  notes: z.string().max(500).optional().nullable(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'OPERATIONS'])
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const group = await createGroup(parsed.data, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, group }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
