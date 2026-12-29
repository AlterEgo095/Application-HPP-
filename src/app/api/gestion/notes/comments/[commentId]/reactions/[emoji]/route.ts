/**
 * Phase 8G-4 (D-P8G-4=A) — Réactions emoji d'un commentaire, emoji dans l'URL.
 * POST / DELETE avec [emoji] en paramètre de route (decodeURIComponent puis
 * validation contre les 5 emojis fixes → 400 INVALID_EMOJI sinon).
 * Interchangeable avec la route parente /reactions (même lib, implémentation fine).
 */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { addReaction, removeReaction } from '@/lib/hpp-notes-collab'

export const dynamic = 'force-dynamic'

function decodeEmoji(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    throw new HttpError(400, 'INVALID_EMOJI', 'Emoji de réaction invalide')
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ commentId: string; emoji: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('gestion-comment', g.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    const { commentId, emoji: rawEmoji } = await ctx.params
    const result = await addReaction(commentId, decodeEmoji(rawEmoji), g.session.sub, g.session.role)
    return NextResponse.json({ ok: true, reactions: result.reactions })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ commentId: string; emoji: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { commentId, emoji: rawEmoji } = await ctx.params
    const removed = await removeReaction(commentId, decodeEmoji(rawEmoji), g.session.sub)
    return NextResponse.json({ ok: true, removed })
  } catch (e) {
    return errorResponse(e)
  }
}
