/** Export CSV de la sélection multi-select (Phase 2 §3.11) — max 100. */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { buildClientsCsv } from '@/lib/hpp-clients-export'

export const dynamic = 'force-dynamic'

const schema = z.object({ clientIds: z.array(z.string()).min(1).max(100) })

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Requête invalide (max 100)' }, { status: 400 })
  const { csv, fileName, rowCount } = await buildClientsCsv(parsed.data.clientIds)
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_EXPORT',
    entity: 'Client', entityId: undefined, ip: g.ip, meta: { rowCount, selection: true },
  })
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${fileName}"`,
    },
  })
}
