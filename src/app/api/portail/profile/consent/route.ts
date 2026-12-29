/**
 * Phase 8D-1 (D-P8D-1=A) — GET : état des 4 consentements du user connecté
 * + texte de consentement effectif + version. Défaut = non consenti (jamais
 * pré-coché). Portail self-service uniquement (withClientScope).
 */
import { NextResponse } from 'next/server'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { CONSENT_VERSION, getConsentText, getUserConsents } from '@/lib/hpp-consent'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    const [consents, text] = await Promise.all([getUserConsents(g.session.session.sub), getConsentText()])
    return NextResponse.json({ consents, text, version: CONSENT_VERSION })
  } catch (e) {
    return errorResponse(e)
  }
}
