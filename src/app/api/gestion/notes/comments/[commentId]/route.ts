/**
 * Phase 8G-3 (D-P8G-3) — Édition / suppression d'un commentaire de note.
 * PATCH  : contenu re-sanitizé — auteur only, fenêtre 5 minutes (contrôle service).
 * DELETE : soft-delete (archivedAt) — auteur ou ADMIN.
 * Sécurité : withGestion (staff) · rate limit gestion-comment (PATCH).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { deleteComment, editComment } from '@/lib/hpp-notes-collab'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({ content: z.string().min(1).max(2000) })

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ commentId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('gestion-comment', g.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    const { commentId } = await ctx.params
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    await editComment({ commentId, userId: g.session.sub, content: parsed.data.content })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ commentId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { commentId } = await ctx.params
  try {
    await deleteComment({ commentId, userId: g.session.sub, role: g.session.role })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
