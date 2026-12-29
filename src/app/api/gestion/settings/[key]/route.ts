/**
 * Une config (ADMIN) — Phase 7.5 GAP-ADMIN-3.
 * GET   /api/gestion/settings/[key]
 * PATCH /api/gestion/settings/[key]  body: { value }
 * Validation par type + regex, audit SETTINGS_UPDATED, invalidation cache.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { getCompanyConfig, updateCompanyConfig } from '@/lib/hpp-company-settings'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ key: string }> }

export async function GET(_req: NextRequest, ctx: Ctx) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { key } = await ctx.params
    const value = await getCompanyConfig(key)
    if (value === null) return NextResponse.json({ error: 'NOT_FOUND', message: 'Configuration inconnue' }, { status: 404 })
    return NextResponse.json({ key, value })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { key } = await ctx.params
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Champs invalides' }, { status: 400 })
    const row = await updateCompanyConfig({ sub: g.session.sub, role: g.session.role }, key, (body as { value: unknown }).value)
    return NextResponse.json({ ok: true, config: row })
  } catch (e) {
    return errorResponse(e)
  }
}
