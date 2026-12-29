/**
 * Phase 8G-4 (D-P8G-4=A) — Réactions emoji d'un commentaire (5 emojis fixes).
 * POST   : ajoute / confirme la réaction du viewer (upsert idempotent).
 * DELETE : retire la réaction du viewer (emoji en body OU query param) — idempotent.
 * Sécurité : withGestion (staff) · rate limit gestion-comment (POST).
 * NB : la route /reactions/[emoji] est interchangeable avec celle-ci (même lib).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { addReaction, removeReaction } from '@/lib/hpp-notes-collab'

export const dynamic = 'force-dynamic'

const postSchema = z.object({ emoji: z.string().min(1).max(8) })

export async function POST(req: NextRequest, ctx: { params: Promise<{ commentId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('gestion-comment', g.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    const { commentId } = await ctx.params
    const parsed = postSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    }
    const result = await addReaction(commentId, parsed.data.emoji, g.session.sub, g.session.role)
    return NextResponse.json({ ok: true, reactions: result.reactions })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ commentId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { commentId } = await ctx.params
    const bodyEmoji = (await req.json().catch(() => null)) as { emoji?: string } | null
    const emoji = bodyEmoji?.emoji ?? req.nextUrl.searchParams.get('emoji')
    if (!emoji) throw new HttpError(400, 'INVALID_EMOJI', 'Emoji de réaction requis')
    const removed = await removeReaction(commentId, emoji, g.session.sub)
    return NextResponse.json({ ok: true, removed })
  } catch (e) {
    return errorResponse(e)
  }
}
