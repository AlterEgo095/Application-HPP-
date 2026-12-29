/** Annulation en masse (max 50, motif commun) — chaque annulation est atomique. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { cancelQuote } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({ ids: z.array(z.string().min(1)).min(1).max(50), reason: z.string().min(1).max(500) })

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', message: 'Sélectionnez entre 1 et 50 devis + motif requis' }, { status: 400 })
    }
    const results: { id: string; ok: boolean; error?: string }[] = []
    for (const id of parsed.data.ids) {
      try {
        await cancelQuote(id, parsed.data.reason, g.session.sub, g.session.role)
        results.push({ id, ok: true })
      } catch (e) {
        results.push({ id, ok: false, error: e instanceof HttpError ? e.code : 'INTERNAL' })
      }
    }
    const succeeded = results.filter((r) => r.ok).length
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'QUOTE_BULK_CANCELLED',
      entity: 'Quote', entityId: undefined, ip: g.ip, meta: { requested: results.length, succeeded },
    })
    return NextResponse.json({ ok: true, results })
  } catch (e) {
    return errorResponse(e)
  }
}
