/**
 * Phase 8D-2 (D-P8D-2/3/4=A) — Données collectées du client (transparence RGPD).
 *
 * GET    : ce que HPP détient (device, dernière position, WhatsApp, compteurs
 *          analytics) + état des consentements — alimente /portail/profile.
 * PATCH  : numéro WhatsApp SAISI MANUELLEMENT (jamais de scraping) — consentement
 *          WHATSAPP vérifié côté serveur (403 sinon), format E.164 (400 sinon).
 * DELETE : droit à l'effacement TOTAL — purge device + géoloc + WhatsApp +
 *          compteurs analytics + preuve de refus sur les 4 finalités.
 *
 * Sécurité : withClientScope (self-service uniquement) · rate limit
 * profile-tracking 10/min/user · audits DATA_COLLECTED / WHATSAPP_UPDATED /
 * DATA_ERASED sans valeur PII.
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withClientScope } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { getCollectedData, setWhatsAppNumber, wipeAllCollectedData } from '@/lib/hpp-tracking'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    return NextResponse.json(await getCollectedData(g.session.session.sub))
  } catch (e) {
    return errorResponse(e)
  }
}

const patchSchema = z.object({ whatsappNumber: z.string().min(1).max(20) })

export async function PATCH(req: NextRequest) {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('profile-tracking', g.session.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      throw new HttpError(400, 'INVALID_BODY', 'Requête invalide (whatsappNumber requis)')
    }
    await setWhatsAppNumber(g.session.session.sub, parsed.data.whatsappNumber, { actorRole: 'CLIENT' })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE() {
  const g = await withClientScope()
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('profile-tracking', g.session.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    await wipeAllCollectedData(g.session.session.sub, { actorRole: 'CLIENT' })
    return NextResponse.json({ ok: true, redirect: '/portail/profile/consent' })
  } catch (e) {
    return errorResponse(e)
  }
}
