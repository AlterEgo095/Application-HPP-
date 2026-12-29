/**
 * Phase 8G-3 (D-P8G-3) — Fil de commentaires d'une note interne.
 * GET  : liste le thread (createdAt asc, réactions groupées, droits canEdit/canDelete).
 * POST : publie un commentaire (contenu sanitizé serveur, mentions résolues).
 * Sécurité : withGestion (staff) · rate limit gestion-comment 30/min/user (POST).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { createComment, listComments } from '@/lib/hpp-notes-collab'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  const { id } = await ctx.params
  try {
    const result = await listComments(id, g.session.sub, g.session.role)
    return NextResponse.json(result)
  } catch (e) {
    return errorResponse(e)
  }
}

const createSchema = z.object({ content: z.string().min(1).max(2000) })

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('gestion-comment', g.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    const { id } = await ctx.params
    const parsed = createSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const comment = await createComment({
      noteId: id,
      authorId: g.session.sub,
      authorRole: g.session.role,
      content: parsed.data.content,
    })
    return NextResponse.json({ ok: true, comment })
  } catch (e) {
    return errorResponse(e)
  }
}
