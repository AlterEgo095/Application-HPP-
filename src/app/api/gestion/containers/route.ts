/**
 * Phase 8B-2 — API conteneurs : liste + création.
 * GET : tout staff (D-P8B-7) · POST : ADMIN + OPERATIONS (logistique).
 * Numéro ISO 6346 validé service (regex + 409 doublon).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { createContainer, listContainers } from '@/lib/hpp-containers'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const items = await listContainers({ status: sp.get('status') ?? undefined, q: sp.get('q') ?? undefined })
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}

const createSchema = z.object({
  number: z.string().min(10).max(11),
  seal: z.string().max(30).optional().nullable(),
  size: z.enum(['20DV', '40DV', '40HC', 'LCL']).optional(),
  carrier: z.string().max(80).optional().nullable(),
  vessel: z.string().max(80).optional().nullable(),
  originPort: z.string().max(80).optional().nullable(),
  destPort: z.string().max(80).optional().nullable(),
  etdAt: z.string().optional().nullable(),
  etaAt: z.string().optional().nullable(),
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
    const container = await createContainer(parsed.data, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, container }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
