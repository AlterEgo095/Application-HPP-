/**
 * Sentry — initialisation navigateur (Phase 7.1).
 * Chargé automatiquement par Next.js côté client si le fichier existe.
 *
 * Dormant sans NEXT_PUBLIC_SENTRY_DSN. Import DYNAMIQUE : le chunk Sentry n'est
 * téléchargé par le navigateur QUE si le DSN est injecté au build — le budget
 * bundle (≤ 200 KB gzip/route) reste intact tant que Sentry est inactif.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN
if (dsn) {
  void import('@sentry/nextjs').then(async ({ init }) => {
    const { scrubEvent } = await import('@/lib/hpp-sentry')
    init({
      dsn,
      tracesSampleRate: 0.1,
      beforeSend: scrubEvent,
    })
  })
}
