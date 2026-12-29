/**
 * Phase 8D-1 (D-P8D-1=A) — Grant / Revoke d'UNE finalité :
 *   POST   → accorde (upsert granted=true, efface révocation)
 *   DELETE → révoque (granted=false + revokedAt + purge async des données)
 * Type validé ∈ DEVICE_INFO | GEOLOCATION | WHATSAPP | ANALYTICS.
 * Portail self-service uniquement (withClientScope) — audit sans donnée PII.
 */
import { NextRequest, NextResponse } from 'next/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { grantConsent, isConsentType, revokeConsent } from '@/lib/hpp-consent'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, ctx: { params: Promise<{ type: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { type } = await ctx.params
    if (!isConsentType(type)) {
      return NextResponse.json({ error: 'CONSENT_INVALID_TYPE' }, { status: 400 })
    }
    const state = await grantConsent(g.session.session.sub, type, {
      ip: g.ip,
      userAgent: req.headers.get('user-agent') ?? undefined,
      actorRole: g.session.session.role,
    })
    return NextResponse.json({ ok: true, consent: state })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ type: string }> }) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const { type } = await ctx.params
    if (!isConsentType(type)) {
      return NextResponse.json({ error: 'CONSENT_INVALID_TYPE' }, { status: 400 })
    }
    const state = await revokeConsent(g.session.session.sub, type, {
      ip: g.ip,
      userAgent: req.headers.get('user-agent') ?? undefined,
      actorRole: g.session.session.role,
    })
    return NextResponse.json({ ok: true, consent: state })
  } catch (e) {
    return errorResponse(e)
  }
}
