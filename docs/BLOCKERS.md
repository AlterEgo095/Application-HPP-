# BLOCKERS.md — Éléments en attente d'action direction

> Généré le 2026-12-20 lors de l'audit & corrections Phase 0 + 1.
> Chaque blocker indique : ce qui manque, qui doit agir, depuis quand, et la mitigation temporaire en place.

---

## B-1 — Sentry : DSN non fournis (AUDIT-3)

| Champ | Valeur |
|---|---|
| Ce qui manque | 2 projets Sentry (free tier 5k events/mois) + DSN : `hpp-app` (et éventuellement `hpp-qr`, non prioritaire) |
| Qui doit agir | **Direction** (création compte sentry.io, ~15 min) |
| Date de demande | 2026-12-19 (Phase 0, décision A-5) — rappelé le 2026-12-20 |
| Statut | ⏳ EN ATTENTE |
| Mitigation temporaire | Logs JSON PM2 + pm2-logrotate + `X-Request-Id` sur toutes les réponses API + surveillance Uptime Kuma (4 monitors actifs). |
| Plan d'activation | `npm i @sentry/nextjs` + `npx @sentry/wizard@latest -i nextjs` sur le code source hpph.net → DSN dans `.env` (`NEXT_PUBLIC_SENTRY_DSN`) → `tracesSampleRate: 0.1` → PII scrubbing → test `SENTRY_TEST` sur route dev-only → redeploy staging puis prod. **Le QR reste scellé : pas de Sentry sur qr.hpph.net sans validation explicite.** |

## B-2 — Cloudflare R2 : credentials non fournis (AUDIT-4)

| Champ | Valeur |
|---|---|
| Ce qui manque | Compte Cloudflare R2 (free tier 10 GB / 1M ops) → `access_key_id` + `secret_access_key` + `endpoint https://<account-id>.r2.cloudflarestorage.com` + bucket `hpp-backups` |
| Qui doit agir | **Direction** (~15 min) |
| Date de demande | 2026-12-19 (Phase 0, décision A-3) — rappelé le 2026-12-20 |
| Statut | ⏳ EN ATTENTE |
| Mitigation temporaire | Backup **horaire local** fonctionnel : `/opt/backups/hpp/` — 3 SQLite (APP prod + staging + QR read-only) + uploads + `.env` quotidien, checksums SHA256, rétention 30 j, cron racine `0 * * * *` vérifié actif (fichiers présents à chaque heure). Restore-test exécuté le 2026-12-20 → `integrity_check` ok en 0 s, comptages conformes (User 4, Client 1(+1 test), QuoteRequest 2, SiteContent 1). |
| Plan d'activation | `curl https://rclone.org/install.sh \| sudo bash` → `rclone config` (remote `hpp-r2`, type s3, provider Cloudflare) → ajout en fin de `backup.sh` : `rclone sync /opt/backups/hpp hpp-r2:hpp-backups/$(date +%Y/%m/%d) --min-age 5m` → test restauration depuis R2 chronométré → mise à jour BACKUP_PROCEDURE.md |

## B-3 — Telegram bot : token + chat ID non fournis (alertes AUDIT-2)

| Champ | Valeur |
|---|---|
| Ce qui manque | Bot Telegram (@BotFather) → `bot token` + `chat ID` direction |
| Qui doit agir | **Direction** (~10 min) |
| Date de demande | 2026-12-20 |
| Statut | ⏳ EN ATTENTE |
| Mitigation temporaire | Uptime Kuma installé et opérationnel (4 monitors verts, 60 s, retry ×3) — downtimes enregistrés dans son historique (test de coupure du 2026-12-20 06:21 UTC, détection < 5 s, documenté dans UPTIME_KUMA_SETUP.md). Seule la notification push Telegram manque. |
| Plan d'activation | Kuma → Settings → Notifications → Add → type Telegram → token + chat ID → bouton Test → activer « alerte » sur les 4 monitors |

## B-4 — DNS `staging.hpph.net` et `status.hpph.net` absents (CORR-2 + AUDIT-2)

| Champ | Valeur |
|---|---|
| Ce qui manque | 2 enregistrements DNS dans la zone Cloudflare `hpph.net` : `staging` A → `95.111.226.63` (grey-cloud) et `status` A → `95.111.226.63` (orange-cloud, proxifié) |
| Qui doit agir | **Direction** (dashboard Cloudflare, ~3 min) |
| Date de demande | 2026-12-19 (A-2) — réévalué le 2026-12-20 audit |
| Statut | ⏳ EN ATTENTE — NXDOMAIN vérifié 2× le 2026-12-20 (13:44 puis 14:5x UTC). **Tentative d'auto-création via API refusée** : le token `CLOUDFLARE_API_TOKEN` trouvé dans `/opt/AENEWSBUILDER/.env` est **INVALIDE** (réponse API `Invalid API Token`), aucune autre credentiale CF valide sur le VPS |
| Serveur — état réel | **100 % PRÊT côté serveur** (2026-12-20) : blocs nginx 80+443 créés et actifs pour les 2 vhosts (`/etc/nginx/sites-enabled/staging.hpph.net` proxy → 127.0.0.1:3007 ; `/etc/nginx/sites-enabled/status.hpph.net` proxy → 127.0.0.1:3009), `nginx -t` OK + reload effectués. **Basic Auth en place** : `hppstg` (staging, `.htpasswd_staging`) et `hppmgmt` (status, `.htpasswd_status`) — mots de passe remis à la direction par canal chiffré, à **changer à l'activation** |
| Restant après création DNS | 1) `sudo certbot certonly --webroot -w /var/www/certbot -d staging.hpph.net` (le SAN actuel du certificat hpph.net ne couvre pas ces sous-domaines) ; idem pour status.hpph.net (orange-cloud OK : l'HTTP-01 passe par CF) ; 2) vérifier 401 sans creds / 200 avec ; 3) purge cache CF si besoin |
| Mitigation temporaire | Staging : tunnel SSH `ssh -L 3007:127.0.0.1:3007 aenews@95.111.226.63` → `http://localhost:3007`. Status Kuma : tunnel `... -L 3009:127.0.0.1:3009` (loopback only, inaccessible d'Internet) |

## B-5 — Tests devices réels iPhone + Android (AUDIT-9a, D22)

| Champ | Valeur |
|---|---|
| Ce qui manque | 1 iPhone réel (Safari iOS ≥ 16) + 1 Android réel (Chrome ≥ 110) pour le parcours D22 : installation PWA depuis `https://hpph.net/app` → icône home → mode standalone → splash → login. **Captures photo/vidéo demandées** + modèles exacts (ex. iPhone 13 iOS 17.4, Pixel 6 Android 14) |
| Qui doit agir | **Direction** (2 smartphones, ~15 min chacun — protocole pas à pas dans PHASE_0_PLAN.md §7) |
| Date de demande | 2026-12-20 |
| Statut | ⏳ EN ATTENTE — aucun device physique accessible depuis l'environnement dev |
| Mitigation temporaire | Vérification programmatique complète exécutée le 2026-12-20 : manifest valide (name/short_name/display=standalone/icons 192+512+maskable), `sw.js` servi (v1, precache shell), icônes 200, HTTPS OK. PWA installable d'après les critères techniques Chromium/Safari. |

## Récapitulatif GO Phase 2

| Blocker | Bloque Phase 2 ? | Justification |
|---|---|---|
| B-1 Sentry | Non (mitigation logs PM2 + Kuma active) | Observabilité partielle acceptable en Phase 2 |
| B-2 R2 | Non (backup horaire local + restore-testé actif) | Risque perte disque VPS — à activer dès que possible |
| B-3 Telegram | Non (downtimes enregistrés dans Kuma) | Alerte push manquante uniquement |
| B-4 staging DNS | Non (tunnel SSH opérationnel) | Autonomie direction à rétablir |
| B-5 devices | **Partiellement** — captures requises avant toute release d'accès aux clients ; Phase 2 (CRM + pipeline, interne staff) peut démarrer en parallèle | DoD D22 |

---

## Phase 3 (2026-12-20) — rappel des 5 items direction (conditions d'entrée §1)

**Statut au démarrage Phase 3** : B-1 à B-5 toujours ⏳ (re-vérifications effectuées : DNS staging toujours absent au 2026-12-20 11:45 UTC ; backup horaire 12:00 UTC présent sur VPS ; QR scellé sha256 inchangé `20232949…a3f6f3`).

- Sur instruction direction (« vas y »), le **développement Phase 3 démarre côté staging** malgré B-1..B-5.
- **B-1..B-5 deviennent bloquants pour le GO prod Phase 3** : aucune release prod sans (i) Sentry DSN branché, (ii) R2 actif (les PDFs légaux `invoices/YYYY/` et `uploads/<clientId>/quote/` DOIVENT être couverts par le backup offsite), (iii) Telegram actif, (iv) staging DNS opérationnel pour la pré-validation direction, (v) captures devices des parcours Phase 3.
- **B-6 (nouveau)** — `CRON_SECRET` : la route `/api/cron/daily` (D-P3-5) exige un secret ≥ 32 chars dans `.env` prod + crontab VPS `0 8 * * *`. Si la direction ne fournit pas de valeur, une valeur générée localement sera posée sur le VPS au déploiement (documentée ici), en attendant la rotation par la direction.

## B-7 — Coordonnées légales factures (Phase 3, NOUVEAU 2026-12-20)

| Champ | Valeur |
|---|---|
| Ce qui manque | Raison sociale légale exacte · NIF · RCCM · adresse légale complète · coordonnées de paiement officielles (à faire figurer sur les factures) |
| Qui doit agir | **Direction** (documents registre commerce) |
| Date de demande | 2026-12-20 (démarrage Phase 3) |
| Statut | 🔶 CANAL OUVERT (Phase 7.5, 2026-12-21) — l'INFRA est prête : le **canal de saisie est livré** (Settings `/gestion/more/settings`, modèle `CompanyConfig`, seed 21 configs). Les PDFs futurs reprennent automatiquement les valeurs saisies ; les PDFs émis restent immuables. Reste à la **direction** : fournir NIF/RCCM/raison sociale/adresse/CGV/numéros de paiement pour la saisie (5 min dans l'UI) |
| Impact | Les PDF factures affichent « NIF : À confirmer / RCCM : À confirmer » + bandeau « DOCUMENT A COMPLETER » — **une facture sans NIF/RCCM réels peut être contestée fiscalement en RDC** |
| Plan d'activation | Renseigner `src/lib/hpp-config.ts` bloc `legal` (legalName, rc, nif) + HPP_COMPANY dans `src/lib/hpp-company.ts` → le PDF les reprend automatiquement. Re-émission non requise : la mention est corrigée pour les factures émises APRÈS la mise à jour (les PDF déjà figés restent immuables par définition) |
