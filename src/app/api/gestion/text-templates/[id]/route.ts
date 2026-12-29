/**
 * Phase 8E-2 — API template texte [id] : GET (staff), PATCH (ADMIN), DELETE = archive (ADMIN).
 * Le PATCH re-sanitize le contenu ; l'archive est un soft-delete (archivedAt).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { getTextTemplate, updateTextTemplate, archiveTextTemplate } from '@/lib/hpp-text-templates'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    const template = await getTextTemplate(id)
    return NextResponse.json({ template })
  } catch (e) {
    return errorResponse(e)
  }
}

const patchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  category: z.enum(['CGV', 'PAYMENT_TERMS', 'DELIVERY', 'WARRANTY', 'LEGAL']).optional(),
  content: z.string().min(1).max(4000).optional(),
  isDefault: z.boolean().optional(),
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
    const template = await updateTextTemplate(id, parsed.data, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, template })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Soft-delete (archived) — jamais de hard delete (interdit global). */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const { id } = await ctx.params
    await archiveTextTemplate(id, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
