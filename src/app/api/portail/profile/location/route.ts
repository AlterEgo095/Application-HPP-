/**
 * Phase 8D-2 (D-P8D-3=A) — POST : enregistre la DERNIÈRE position du client.
 * UNE position volontaire (navigator.geolocation.getCurrentPosition côté
 * client) — jamais de tracking continu ni de polling GPS.
 * Sécurité : withClientScope · hasConsent(GEOLOCATION) côté serveur (403 sinon)
 * · rate limit profile-tracking 10/min/user · audit DATA_COLLECTED (type only).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { collectLocation } from '@/lib/hpp-tracking'

export const dynamic = 'force-dynamic'

const schema = z.object({
  lat: z.number(),
  lng: z.number(),
  accuracy: z.number().nullable().optional(),
})

export async function POST(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('profile-tracking', g.session.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    const parsed = schema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      throw new HttpError(400, 'INVALID_BODY', 'Requête invalide (lat, lng, accuracy requis)')
    }
    const { lat, lng, accuracy } = parsed.data
    const ok = await collectLocation(g.session.session.sub, lat, lng, accuracy ?? null, { actorRole: 'CLIENT' })
    if (!ok) {
      return NextResponse.json(
        { error: 'CONSENT_REQUIRED', message: 'Consentement localisation requis — activez-le dans Gérer mes consentements' },
        { status: 403 },
      )
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
