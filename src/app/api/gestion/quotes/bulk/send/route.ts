/** Envoi en masse (max 50) — chaque envoi est atomique et indépendant, résultats par item. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { sendQuote } from '@/lib/hpp-quote-service'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({ ids: z.array(z.string().min(1)).min(1).max(50) })

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'BULK_LIMIT', message: 'Sélectionnez entre 1 et 50 devis' }, { status: 400 })
    }
    const results: { id: string; ok: boolean; error?: string }[] = []
    for (const id of parsed.data.ids) {
      try {
        await sendQuote(id, g.session.sub, g.session.role)
        results.push({ id, ok: true })
      } catch (e) {
        results.push({ id, ok: false, error: e instanceof HttpError ? e.code : 'INTERNAL' })
      }
    }
    const succeeded = results.filter((r) => r.ok).length
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'QUOTE_BULK_SENT',
      entity: 'Quote', entityId: undefined, ip: g.ip, meta: { requested: results.length, succeeded },
    })
    return NextResponse.json({ ok: true, results })
  } catch (e) {
    return errorResponse(e)
  }
}
