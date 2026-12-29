# SENTRY_SETUP.md — Monitoring d'erreurs (Phase 7.1)

> Statut au 2026-12-21 : **code branché, dormant** (aucun DSN fourni — B-1 toujours
> ⏳ côté direction). L'activation prendra **15 min** une fois le DSN reçu.

## 1. Ce qui est déjà en place (code livré)

| Élément | Fichier | Rôle |
|---|---|---|
| Init serveur/edge | `src/instrumentation.ts` | `Sentry.init` si DSN présent, `tracesSampleRate: 0.1`, PII scrubbing |
| Init navigateur | `src/instrumentation-client.ts` | idem côté client (erreurs front + transitions router) |
| Scrubbing PII | `src/lib/hpp-sentry.ts` | rédaction password/secret/token/email/cookies (OWASP A09) |
| Route de test | `src/app/api/dev/sentry-test` | `GET` lève `SENTRY_TEST` si `HPP_SENTRY_TEST=1`, sinon 404 |
| Dépendance | `@sentry/nextjs@11.x` | installée (bundle impact : ~0 tant que DSN absent — init court-circuité) |

## 2. Activation (quand le DSN arrive — 15 min)

1. Créer le projet `hpp-app` sur sentry.io (platform **Next.js**) → copier le DSN.
2. Poser dans `/opt/HPP-APP/.env` :
   ```
   SENTRY_DSN=https://…@o….ingest.sentry.io/…
   NEXT_PUBLIC_SENTRY_DSN=https://…@o….ingest.sentry.io/…   # même valeur
   ```
3. (Optionnel, source maps) `npx @sentry/wizard@latest -i nextjs` sur le poste de
   build + `SENTRY_AUTH_TOKEN` pour l'upload des maps. Sans cela, les stack traces
   restent lisibles mais minifiées.
4. `pm2 restart hpp-app` (le scellé QR n'est PAS touché : aucun fichier QR modifié).
5. Test pipeline :
   ```
   # sur le VPS, le temps du test uniquement :
   HPP_SENTRY_TEST=1 pm2 restart hpp-app --update-env
   curl -s https://hpph.net/api/dev/sentry-test      # → 500 avec exception SENTRY_TEST
   # vérifier l'event dans Sentry dashboard (issues) — capture d'écran direction
   pm2 restart hpp-app                                # retire le flag (env absente)
   ```
6. Alerte : Sentry → Alerts → New Alert Rule → « issue newly seen » OU volume
   **> 10 events/h** → destination : webhook Telegram (B-3) ou email direction.

## 3. Mitigation actuelle (dormant)

Logs JSON PM2 + pm2-logrotate + `X-Request-Id` sur toutes les réponses API +
Uptime Kuma 4 monitors (Phase 1) — inchangés tant que le DSN n'arrive pas.

## 4. Ce que Sentry apportera

- Erreurs front + back avec stack traces, release, browser/device.
- Performance (traces 10 %) sur les routes API lentes.
- Volume d'events estimé : < 1k/mois (app saine) — largement sous le free tier.

## 5. Checklist direction

- [ ] Projet `hpp-app` créé sur sentry.io
- [ ] DSN transmis au dev (canal chiffré)
- [ ] Après activation : capture dashboard avec l'event `SENTRY_TEST` reçu
- [ ] Règle d'alerte > 10 events/h configurée (email ou Telegram)
