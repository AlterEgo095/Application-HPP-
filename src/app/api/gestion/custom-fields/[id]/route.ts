/**
 * Phase 8F-2 — API custom field [id] : GET (staff), PATCH (ADMIN), DELETE =
 * ARCHIVE soft (ADMIN). key + fieldType immuables (D-P8F-6) — le PATCH les
 * refuse avec 400. isActive=false → archivedAt posé, valeurs CONSERVÉES.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import {
  archiveCustomFieldDefinition,
  getCustomFieldDefinition,
  restoreCustomFieldDefinition,
  updateCustomFieldDefinition,
} from '@/lib/hpp-custom-fields'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const definition = await getCustomFieldDefinition(id)
    return NextResponse.json({ definition })
  } catch (e) {
    return errorResponse(e)
  }
}

const patchSchema = z.object({
  label: z.string().min(3).max(100).optional(),
  description: z.string().max(300).optional().nullable(),
  enumValues: z.array(z.string().min(1).max(100)).max(50).optional(),
  validation: z.string().max(200).optional().nullable(),
  required: z.boolean().optional(),
  defaultValue: z.string().max(5000).optional().nullable(),
  visibleInList: z.boolean().optional(),
  filterable: z.boolean().optional(),
  order: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const definition = await updateCustomFieldDefinition(id, parsed.data, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, definition })
  } catch (e) {
    return errorResponse(e)
  }
}

/** DELETE = ARCHIVE (soft-delete) — les CustomFieldValue existantes sont conservées. */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const definition = await archiveCustomFieldDefinition(id, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, definition })
  } catch (e) {
    return errorResponse(e)
  }
}

/** POST = RESTORE (réactivation d'un champ archivé — guidance KEY_CONFLICT). */
export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const definition = await restoreCustomFieldDefinition(id, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, definition })
  } catch (e) {
    return errorResponse(e)
  }
}
