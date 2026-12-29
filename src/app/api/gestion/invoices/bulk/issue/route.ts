/** Émission en masse (max 50) — chaque émission est atomique (rollback sans trou de numérotation). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { errorResponse } from '@/lib/hpp-errors'
import { issueInvoicesBulk } from '@/lib/hpp-invoice-service'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({ ids: z.array(z.string().min(1)).min(1).max(50) })

export async function POST(req: NextRequest) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'BULK_LIMIT', message: 'Sélectionnez entre 1 et 50 factures' }, { status: 400 })
    }
    const results = await issueInvoicesBulk(parsed.data.ids, g.session.sub, g.session.role)
    const succeeded = results.filter((r) => r.ok).length
    await writeAuditLog({
      actorId: g.session.sub, actorRole: g.session.role, action: 'INVOICE_BULK_ISSUED',
      entity: 'Invoice', entityId: undefined, ip: g.ip, meta: { requested: results.length, succeeded },
    })
    return NextResponse.json({ ok: true, results })
  } catch (e) {
    return errorResponse(e)
  }
}
