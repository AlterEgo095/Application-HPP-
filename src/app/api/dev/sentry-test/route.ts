import { NextResponse } from 'next/server'

/**
 * Route de TEST Sentry (Phase 7.1) — volontairement séparée des routes métier.
 * Dormante : 404 tant que HPP_SENTRY_TEST != '1' (variable posée UNIQUEMENT le
 * temps de la vérification dashboard, puis retirée).
 *
 * Procédure : cf. docs/SENTRY_SETUP.md §5.
 */
export const dynamic = 'force-dynamic'

export async function GET() {
  if (process.env.HPP_SENTRY_TEST !== '1') {
    return NextResponse.json({ ok: false, message: 'Route de test désactivée' }, { status: 404 })
  }
  throw new Error('SENTRY_TEST — vérification pipeline Sentry (Phase 7.1)')
}
