/** Phase 8C — GET /api/gestion/messages-bulk/recipients-preview : comptage rapide
 *  des destinataires pour le sélecteur de cible du wizard (temps réel).
 *  Query : targetType (requis) + tag | listId | clientIds (comma-separated). */
import { NextRequest, NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { resolveRecipients, MASS_TARGET_TYPES, type MassTargetType } from '@/lib/hpp-mass-message'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  const url = new URL(req.url)
  const targetType = url.searchParams.get('targetType') ?? ''
  if (!(MASS_TARGET_TYPES as readonly string[]).includes(targetType)) {
    return NextResponse.json({ error: 'targetType invalide', code: 'INVALID_INPUT' }, { status: 400 })
  }
  const targetData: Record<string, unknown> = {}
  const tag = url.searchParams.get('tag')
  const listId = url.searchParams.get('listId')
  const clientIds = url.searchParams.get('clientIds')
  if (tag) targetData.tag = tag
  if (listId) targetData.listId = listId
  if (clientIds) targetData.clientIds = clientIds.split(',').filter((s) => s.trim() !== '')
  try {
    const resolution = await resolveRecipients(targetType as MassTargetType, targetData)
    return NextResponse.json({ ok: true, total: resolution.total, breakdown: resolution.breakdown })
  } catch (err) {
    // Cible incomplète pendant la sélection : état neutre plutôt qu'erreur UI
    const message = err instanceof Error ? err.message : 'Cible invalide'
    return NextResponse.json({ ok: false, error: message, total: 0, breakdown: { clients: 0, staff: 0, filtered: 0 } })
  }
}
