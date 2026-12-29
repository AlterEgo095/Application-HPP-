/** Annulation en masse (max 50, motif commun) — ADMIN ONLY (§7.3 : void = opération sensible). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { errorResponse } from '@/lib/hpp-errors'
import { voidInvoicesBulk } from '@/lib/hpp-invoice-service'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({ ids: z.array(z.string().min(1)).min(1).max(50), reason: z.string().min(1).max(500) })

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Champs invalides', message: 'Sélectionnez entre 1 et 50 factures + motif requis' }, { status: 400 })
    }
    const results = await voidInvoicesBulk(parsed.data.ids, parsed.data.reason, g.session.sub, g.session.role)
    const succeeded = results.filter((r) => r.ok).length
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'INVOICE_BULK_VOIDED',
      entity: 'Invoice', entityId: undefined, ip: g.ip, meta: { requested: results.length, succeeded },
    })
    return NextResponse.json({ ok: true, results })
  } catch (e) {
    return errorResponse(e)
  }
}
