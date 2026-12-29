/**
 * Phase 8E-2 — API historique de versions : GET (10 dernières, staff) +
 * POST restore (crée une NOUVELLE version — jamais de réécriture).
 * entityType ∈ QUOTE | INVOICE | ORDER | CLIENT_NOTE (whitelist stricte).
 * La restauration réapplique aussi le contenu sur l'entité cible (service dédié).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { listTextVersions, restoreTextVersion, isTextVersionEntityType, isTextVersionField } from '@/lib/hpp-text-templates'
import { sanitizeRichText } from '@/lib/hpp-document-templates'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, ctx: { params: Promise<{ entityType: string; entityId: string }> }) {
  const g = await withGestion()
  if (!g.ok) return g.res
  try {
    const { entityType, entityId } = await ctx.params
    if (!isTextVersionEntityType(entityType)) {
      throw new HttpError(400, 'ENTITY_TYPE_INVALID', 'Type d\u2019entité invalide')
    }
    const url = new URL(req.url)
    const field = url.searchParams.get('field')
    if (field && !isTextVersionField(field)) {
      throw new HttpError(400, 'FIELD_INVALID', 'Champ invalide')
    }
    const items = await listTextVersions(entityType, entityId, field)
    return NextResponse.json({ items })
  } catch (e) {
    return errorResponse(e)
  }
}
