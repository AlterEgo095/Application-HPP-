/**
 * Phase 8F-2 — API valeurs custom fields par entité.
 * GET : tout staff (lecture fiche) · PATCH : ADMIN + COMMERCIAL.
 * PATCH body : { values: { [fieldId]: rawValue } } — validation par type +
 * coercition centralisée (hpp-custom-fields). Réponses d'erreurs par champ
 * (REQUIRED_MISSING / ENUM_INVALID / …). Audit SANS valeurs (0 PII).
 * entityType ∈ 4 validé en route (param URL) ET dans le service.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { getCustomFieldValuesForEntity, setCustomFieldValuesForEntity } from '@/lib/hpp-custom-fields'

export const dynamic = 'force-dynamic'

const ENTITY_TYPES = ['CLIENT', 'QUOTE', 'SHIPMENT', 'ORDER'] as const

export async function GET(_req: NextRequest, ctx: { params: Promise<{ entityType: string; entityId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { entityType, entityId } = await ctx.params
    if (!ENTITY_TYPES.includes(entityType as (typeof ENTITY_TYPES)[number])) {
      return NextResponse.json({ error: 'ENTITY_TYPE_INVALID' }, { status: 400 })
    }
    const items = await getCustomFieldValuesForEntity(entityType, entityId)
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}

const patchSchema = z.object({
  values: z.record(z.string().max(64), z.unknown()),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ entityType: string; entityId: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  try {
    const { entityType, entityId } = await ctx.params
    if (!ENTITY_TYPES.includes(entityType as (typeof ENTITY_TYPES)[number])) {
      return NextResponse.json({ error: 'ENTITY_TYPE_INVALID' }, { status: 400 })
    }
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const result = await setCustomFieldValuesForEntity(entityType, entityId, parsed.data.values, {
      sub: g.session.sub,
      role: g.session.role,
    })
    return NextResponse.json({ ok: result.errors.length === 0, ...result })
  } catch (e) {
    return errorResponse(e)
  }
}
