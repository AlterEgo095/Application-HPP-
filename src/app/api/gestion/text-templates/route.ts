/**
 * Phase 8E-2 — API templates texte (5 catégories fixes, D-P8E-3).
 * GET : ADMIN + COMMERCIAL · POST : ADMIN only (RBAC matrice).
 * Content = HTML sanitizé DOMPurify serveur AVANT stockage (sanitizeRichText).
 * Soft-delete uniquement (archivedAt) — jamais de hard delete.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { createTextTemplate, listTextTemplates } from '@/lib/hpp-text-templates'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const url = new URL(req.url)
    const category = url.searchParams.get('category')
    const items = await listTextTemplates(category)
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}

const createSchema = z.object({
  name: z.string().min(1).max(120),
  category: z.enum(['CGV', 'PAYMENT_TERMS', 'DELIVERY', 'WARRANTY', 'LEGAL']),
  content: z.string().min(1).max(4000),
  isDefault: z.boolean().optional(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const template = await createTextTemplate(parsed.data, { sub: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true, template }, { status: 201 })
  } catch (e) {
    return errorResponse(e)
  }
}
