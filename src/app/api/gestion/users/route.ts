/**
 * Staff (ADMIN) — Phase 7.5 GAP-ADMIN-1.
 * GET  : liste staff avec filtres (rôle, actif/inactif, recherche, tri).
 * POST : création staff (password temp généré côté serveur, retour UNE SEULE FOIS).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { listStaff, createStaff, type StaffRoleFilter } from '@/lib/hpp-staff'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const role = sp.get('role')
    const active = sp.get('active')
    const sort = sp.get('sort')
    const items = await listStaff({
      role: role === 'ADMIN' || role === 'COMMERCIAL' || role === 'OPERATIONS' ? role : undefined,
      active: active === 'true' ? true : active === 'false' ? false : undefined,
      search: sp.get('search') ?? undefined,
      sort: sort === 'name' || sort === 'role' || sort === 'lastLogin' ? sort : undefined,
    })
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}

const createSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  role: z.enum(['ADMIN', 'COMMERCIAL', 'OPERATIONS']),
  /** Optionnel : si absent, password temp 16 chars généré serveur (retourné UNE fois). */
  password: z.string().min(8).max(72).optional(),
  mode: z.enum(['TEMP_PASSWORD', 'INVITATION']).optional(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Champs invalides' }, { status: 400 })
    const { user, tempPassword } = await createStaff(
      { sub: g.session.sub, role: g.session.role },
      { ...parsed.data, role: parsed.data.role as StaffRoleFilter },
    )
    return NextResponse.json({
      ok: true,
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      // Interdit 9 : password temp en clair UNE SEULE FOIS (jamais ré-exposable)
      ...(tempPassword ? { tempPassword } : {}),
    })
  } catch (e) {
    if (e instanceof HttpError) return errorResponse(e)
    return errorResponse(e)
  }
}
