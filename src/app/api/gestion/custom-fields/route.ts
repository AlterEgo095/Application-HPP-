/**
 * Phase 8F-2 — API custom fields (D-P8F-3) : liste + création.
 * GET : tout staff (cohérence 8E — D-P8F-7) · POST : ADMIN only.
 * Validation zod stricte : entityType ∈ 4 · fieldType ∈ 8 · key slug
 * ^[a-z][a-z0-9_]*$ · label 3-100 · enumValues 2..50 si ENUM/MULTI_ENUM.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { createCustomFieldDefinition, listCustomFieldDefinitions } from '@/lib/hpp-custom-fields'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const sp = req.nextUrl.searchParams
    const entityType = sp.get('entityType') ?? undefined
    const includeInactive = sp.get('includeInactive') === '1'
    const items = await listCustomFieldDefinitions({ entityType, includeInactive })
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}

const createSchema = z.object({
  entityType: z.enum(['CLIENT', 'QUOTE', 'SHIPMENT', 'ORDER']),
  key: z.string().regex(/^[a-z][a-z0-9_]*$/, 'key : slug ^[a-z][a-z0-9_]*$').max(40).optional(),
  label: z.string().min(3).max(100),
  description: z.string().max(300).optional().nullable(),
  fieldType: z.enum(['STRING', 'TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'ENUM', 'MULTI_ENUM', 'FILE']),
  enumValues: z.array(z.string().min(1).max(100)).max(50).optional(),
  validation: z.string().max(200).optional().nullable(),
  required: z.boolean().optional(),
  defaultValue: z.string().max(5000).optional().nullable(),
  visibleInList: z.boolean().optional(),
  filterable: z.boolean().optional(),
  order: z.number().int().min(0).max(999).optional(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const def = await createCustomFieldDefinition(parsed.data, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, definition: def }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
