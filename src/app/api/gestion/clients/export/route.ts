/** Export CSV de la vue filtrée actuelle (Phase 2 §3.1) — rate limit 1/min/user + audit CLIENT_EXPORT. */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { writeAuditLog } from '@/lib/hpp-audit'
import { checkRateLimit, clientIp } from '@/lib/hpp-rate-limit'
import { parseClientListParams, buildClientWhere } from '@/lib/hpp-client-filters'
import { buildClientsCsv } from '@/lib/hpp-clients-export'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const ip = clientIp(req)
  const ok = await checkRateLimit('gestion-export', `${g.session.sub}:${ip}`)
  if (!ok) return NextResponse.json({ error: 'Export limité : 1 par minute' }, { status: 429 })

  const params = parseClientListParams(req.nextUrl.searchParams, g.session.sub)
  // L'export respecte exactement la vue filtrée (recherche + filtres), sans pagination.
  const where = buildClientWhere(params)
  const { csv, fileName, rowCount } = await buildClientsCsv(undefined, where)
  await writeAuditLog({
    actorId: g.session.sub, actorRole: g.session.role, action: 'CLIENT_EXPORT',
    entity: 'Client', entityId: undefined, ip, meta: { rowCount, filters: { ...params, me: undefined } },
  })
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${fileName}"`,
    },
  })
}
