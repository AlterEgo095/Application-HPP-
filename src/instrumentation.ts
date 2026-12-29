/**
 * Sentry — initialisation serveur (Phase 7.1).
 *
 * Dormant tant que SENTRY_DSN / NEXT_PUBLIC_SENTRY_DSN n'est pas défini dans
 * l'environnement : aucun impact sur le build, la runtime ni les tests.
 * Activation : voir docs/SENTRY_SETUP.md (DSN direction → .env → pm2 restart).
 *
 * PII scrubbing : jamais de password/email/cookie dans les events (D18/OWASP A09).
 * Note : le runtime edge du middleware n'est pas instrumenté en v11 — durcissement
 * futur documenté dans SENTRY_SETUP.md §6.
 */
export async function register() {
  const dsn = process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN
  if (!dsn) return
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const [{ init }, { scrubEvent }] = await Promise.all([import('@sentry/nextjs'), import('@/lib/hpp-sentry')])
    init({
      dsn,
      tracesSampleRate: 0.1, // free tier 5k events/mois
      beforeSend: scrubEvent,
    })
  }
}
