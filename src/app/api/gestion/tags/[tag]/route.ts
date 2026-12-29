/** PATCH/DELETE tag global (Phase 2 §3.7 + interdit 24) — propagation sur toutes les ClientTag. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { renameTagEverywhere, deleteTagEverywhere, normalizeTag } from '@/lib/hpp-tags'

export const dynamic = 'force-dynamic'

const patchSchema = z.object({
  tag: z.string().min(1).max(40),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
})

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ tag: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { tag: oldTagRaw } = await ctx.params
  const oldTag = decodeURIComponent(oldTagRaw)
  const parsed = patchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Champs invalides', details: parsed.error.flatten().fieldErrors }, { status: 400 })
  try {
    const r = await renameTagEverywhere(normalizeTag(oldTag), parsed.data.tag, parsed.data.color)
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'TAG_UPDATED',
      entity: 'ClientTag', entityId: oldTag, ip: g.ip, meta: { from: oldTag, to: parsed.data.tag, updated: r.updated, removedDuplicates: r.removedDuplicates },
    })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    if (e instanceof Error && e.message === 'TAG_INVALIDE') {
      return NextResponse.json({ error: 'Nouveau tag invalide' }, { status: 400 })
    }
    throw e
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ tag: string }> }) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const { tag: tagRaw } = await ctx.params
  const tag = decodeURIComponent(tagRaw)
  const r = await deleteTagEverywhere(tag)
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'TAG_DELETED',
    entity: 'ClientTag', entityId: tag, ip: g.ip, meta: { tag, updated: r.updated },
  })
  return NextResponse.json({ ok: true, ...r })
}
