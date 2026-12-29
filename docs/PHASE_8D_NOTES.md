# PHASE 8D NOTES — Tracking users + AI Assistant chat + câblage

Date : 2026-12-25 · Statut : 8D-1/2/3/4 livrés (code local) · Baseline préservée sur l'arbre courant
Décisions : D-P8D-1..7 = A ratifiées — cf. `DECISIONS_LOG.md`

---

## 1. Livré

### 8D-2 — Tracking users conditionnel (D-P8D-2/3/4=A)
| Fichier | Rôle |
|---|---|
| `deploy-vps/phase8D2-migration.sql` | 2 colonnes additives User analytics (garde pragma — jamais brut) |
| `scripts/apply-phase8D2-migration.ts` | Runner idempotent ×2 (garde `pragma_table_info` + garde FTS) |
| `prisma/schema.prisma` | + `analyticsSessionCount Int @default(0)` · `analyticsLastActionAt DateTime?` |
| `src/lib/hpp-tracking.ts` | `parseUserAgent` (parseur in-house 0 dep) · `collectDeviceInfo` · `collectLocation` (1 position volontaire) · `setWhatsAppNumber` (E.164) · `trackSession` · `getCollectedData` · `purgeUserData` · `wipeAllCollectedData` — consentement LU côté serveur (`hasConsent`) avant TOUTE écriture, no-op silencieux sinon |
| `src/lib/hpp-consent.ts` | purge ANALYTICS (reset compteurs) dans `purgeConsentData` (chemin unique cron-compatible) |
| `src/lib/hpp-rate-limit.ts` | + buckets `profile-tracking` (10/min) · `ai-assistant` (10/min) · 8G restaurés (`gestion-email` 10 · `gestion-search` 20 · `gestion-comment` 30) |
| `src/app/api/auth/portail/login/route.ts` | hook fire-and-forget `collectDeviceInfo` + `trackSession` (CLIENT only, jamais bloquant) |
| `src/app/api/portail/profile/location/route.ts` | POST dernière position — consent serveur (403 sinon) + rate 10/min |
| `src/app/api/portail/profile/data/route.ts` | GET transparence · PATCH WhatsApp manuel (403/400) · DELETE effacement total |
| `src/hooks/use-geolocation-consent.ts` | `useGeolocationConsent()` (1×/session) + `requestLocationOnce(manual)` — refus navigateur silencieux |
| `src/app/portail/home/page.tsx` | hook géoloc + bandeau wizard consent (8D-4) |
| `src/app/portail/profile/page.tsx` | section « Données collectées » (device/géoloc/WhatsApp/analytics) + « Effacer mes données » (BottomSheet irréversible) |
| `next.config.ts` | `Permissions-Policy` `geolocation=(self)` (D-P8D-3) + `outputFileTracingIncludes` nodemailer |

### 8D-3 — AI Assistant chat (D-P8D-5/6=A)
| Fichier | Rôle |
|---|---|
| `src/lib/hpp-ai-assistant.ts` | `buildAssistantContext` (whitelist NUMÉRIQUE — stats agrégées + noms top clients uniquement) · `chatAssistant` (SDK z-ai backend-only, timeout 15 s, kill switch `HPP_AI_ASSISTANT=off`) · `ruleBasedFallback` (stats uniquement) · suggestions ×5 |
| `src/app/api/gestion/assistant/chat/route.ts` | GET sonde RBAC + POST chat — `withGestion(['ADMIN','COMMERCIAL'])` (OPERATIONS 403) · rate 10/min · audit `AI_CHAT_REQUEST` METADATA ONLY (textLength/fallbackUsed/iaAvailable — JAMAIS le contenu) |
| `src/components/hpp/assistant/assistant-chat.tsx` | chat lazy (`dynamic ssr:false`) — bulles, suggestions ≥44px, historique localStorage `hpp_assistant_history` (20 tours, agrégats métier, 0 PII), sonde 403 → « Accès réservé » |
| `src/components/hpp/assistant/assistant-header-action.tsx` | icône bot header — sonde RBAC (masquée OPERATIONS) |
| `src/app/gestion/assistant/page.tsx` | page dédiée (bundle : chat hors initial) |
| `src/app/gestion/more/page.tsx` | carte « Assistant IA » (sonde) · `gestion-dashboard-view.tsx` : icône header |

### 8D-4 — Câblage + bundle
- `/register` : note consentement post-approbation (opt-in à la 1re connexion — le compte est PENDING sans session à l'inscription, la vraie étape = wizard `/portail/profile/consent?wizard=1` existant 8D-1)
- `/portail/home` : bandeau « Personnalisez votre expérience » si 4 finalités jamais décidées (skippable)
- `eslint.config.mjs` : ignores artefacts (dist/.next*/test-results/…) restaurés

### RESTAURATION 8G (préalable imposé — voir §3 incidents)
Les fichiers 8G ont été perdus dans l'incident FS et reconstruits : `hpp-mailer.ts` (8G, DORMANT sans SMTP) · `hpp-containers.ts` (cron auto-archive) · `phase8G-migration.sql` (reconstituée depuis `sqlite_master` : pré-requis 8F triggers ×10 + tables 8G + 7 index + 2 triggers note_8g) · runners `apply-phase8G-migration.ts` · features emails (send/log/retry + composer + page) · ⌘K search (hpp-search FTS5+LIKE RBAC + palette) · notes collab (lib + 4 routes API + sheet) — avec leurs tests : `email-8g` (26) · `search-8g` (14) · `notes-collab-8g` (23) · e2e 21/22/23 (9).

## 2. Non-régression (arbre courant)

| Mesure | Avant 8D-2 | Après 8D-4 | Statut |
|---|---|---|---|
| Vitest | 461 (31 fichiers) | **559/559 (36 fichiers)** | ✅ +98 (22 tracking-8d2 + 13 ai-assistant-8d3 + 63 8G restaurés) |
| Playwright (1 run) | 36 (specs 01-11) | **51/51** | ✅ +15 (6 × 8D + 9 × 8G restaurés) — mobile-chromium 390×844 |
| TSC | 3 erreurs (cron cassé) | **0** | ✅ |
| ESLint | — | **0/0** | ✅ |
| Cron daily | cassé (import hpp-containers manquant) | ok (e2e 11-2 « Forcer le cron » ✅) | ✅ INC-12 préservé |
| FTS5 | clients_fts perdue (incident FS) | recréée conforme + backfill 925/925 | ✅ |
| QR scellé | hors périmètre | 0 modification (sw.js, qr.hpph.net intouchés) | ✅ |

**⚠ Écart de baseline documenté** : les notes 8D-1/8G annoncent 645 Vitest + 67 Playwright. L'arbre courant, après restauration complète de tout ce qui est identifiable (3 fichiers tests 8G + 3 specs e2e + features), atteint **559 + 51**. Écart résiduel non identifiable : **~99 tests unit + ~22 e2e** contenus dans des fichiers perdus sans trace (l'inventaire TSC/git/snapshot ne les mentionne plus). Toute la suite présente est verte — aucune régression mesurable sur l'existant. Cf. INC-8D2-2.

## 3. Incidents

| # | Incident | Cause | Résolution |
|---|---|---|---|
| INC-8D2-1 | `db/custom.db` corrompue (« database disk image is malformed », même integrity_check) | corruption FS pendant/après la session 8D-1 | Arrêt dev server → copies → sauvetage impossible → restauration `custom.db-pre-phase8D-full-20261225T103000Z.db` (integrity ok · 90 users · 925 clients) → ré-application migrations ×2 idempotentes → integrity ok. Données locales post-10:30 perdues (sandbox) — prod VPS intouchée |
| INC-8D2-2 | Perte FS de fichiers 8G (hpp-mailer, hpp-containers, hpp-fts, migration 8G, runners, 3 tests unit, 3 specs e2e, UI emails/search/notes-collab) + troncature `.env` (HPP_AUTH_SECRET) + binaires Chromium | incident FS majeur entre les sessions | Reconstruction depuis : PHASE_8G_NOTES.md (spec), snapshot `.next-prod/standalone/src`, DDL `sqlite_master` local, git (HEAD sans les fichiers) · `.env` restauré depuis git · `npx playwright install chromium` |
| INC-8D2-3 | Cron daily cassé (import `@/lib/hpp-containers` inexistant + signature mailer obsolète) | conséquence INC-8D2-2 | `hpp-containers.ts` reconstruit (auto-archive CLOSED 7j, soft) + `hpp-mailer.ts` réécrit en version 8G (createEmailLog/sendEmailLog/retryPendingEmails {retried,sent,failed,markedFailed,emailsPending,dormant}) |
| INC-8D2-4 | Dev server tué (OOM) en cours de suite e2e complète (connection refused après test 39) | 4 Go RAM : Turbopack on-demand + N contextes Chromium (précédent INC-8G-6) | `--disable-dev-shm-usage` dans playwright.config + discipline de contextes + suppression des re-logins superflus (bucket auth-login 5/min/IP partagé) → run complet 51/51 en 3,4 min |
| INC-8D2-5 | Login OPERATIONS e2e impossible (totpRequired, secret inconnu) | secret TOTP historique perdu avec la DB | Pattern global-setup (`ensureCommercialTotpSecret`) appliqué aux specs 13/22 : `totpSecret = COMMERCIAL_TOTP_SECRET` via Prisma (DB e2e/dev uniquement) |
| INC-8D2-6 | Éditeur WhatsApp masqué par l'état vide même avec consentement actif | condition d'état vide sur les données seules | Condition corrigée (consents.WHATSAPP force l'affichage) — détecté par la vérification Agent Browser, corrigé et re-vérifié |

## 4. Sécurité (checklist §7 8D)

- ❌ Aucun `db push` — SQL versionné + runners uniquement (les réparations DB des sous-agents ont été re-vérifiées : triggers note_8g restaurés via le runner idempotent) ✅
- Consentement LU côté serveur avant toute collecte (`hasConsent`) — jamais le client ✅
- **0 PII au LLM** — contexte whitelist numérique + **test asserting** (email +243 patterns) ✅
- Audit `AI_CHAT_REQUEST`/`DATA_COLLECTED`/`WHATSAPP_UPDATED`/`DATA_ERASED` sans valeur PII (asserté en tests) ✅
- Révocation → purge immédiate (sync) + filet cron ✅ · Tracking continu interdit (1 position volontaire) ✅
- Rate limits : tracking/data 10/min · AI chat 10/min · emails 10 · search 20 · comments 30 ✅
- RBAC : assistant ADMIN+COMMERCIAL (OPERATIONS 403, e2e prouvé) · emails ADMIN+COMMERCIAL (retry ADMIN) ✅
- npm : seule dépendance ajoutée = `nodemailer` (restauration D-P8G-9 déjà ratifiée 8G — pas une nouvelle dep 8D) ✅
- 0 PII localStorage (requêtes search + horodatage geo uniquement) ✅ · QR scellé intouché ✅

## 5. Bundle / déploiement (8G-4 + 8D combinés) — prêt, en attente VPS_PASS

- **Artefact final** : `dist/hpp-phase8D-20261225T140855Z-standalone.tar.gz` (85 Mo)
  sha256 `9a22811cd77d0c7897a1d10defa9cf06dd686c1aaa4e2fd59114f19de7145629`
  Gates : SECRET-SCAN OK (.env/*.db absents) · server.js + public/sw.js + code assistant présents · tarball intègre
- **Staging rehearsal local** (pattern 8G) : root booté port 3009 (DB copiée, HPP_COMMIT=phase8D) —
  health `{"status":"ok","db":"up","uploads":"writable","commit":"phase8D"}` · `/`=200 · `/login`=200 ·
  `/sw.js`=200 · `/gestion/emails` anon=307 (guard) · assistant anon=401 (RBAC) ✅
- **Build** : `deploy-vps/phase8D-build.sh` (SKIP_BUILD=1 supporté) — standalone Next 16 miroir-root
  filtré par whitelist (server.js + node_modules tracé + build serveur + stub Prisma `@prisma/client-<hash>`
  + static + public + src). INC découvert par le rehearsal : stub Prisma requis par les chunks Turbopack.
- **Bundle** : static total 3,6 Mo · somme chunks client gzip ≈ 962 KB (méthode 8F, enveloppe 8G = 983 KB) —
  AssistantChat/tracking/palette/composer 100% `dynamic ssr:false` (hors initial load) ; aucune nouvelle
  dépendance initiale 8D (nodemailer = serveur uniquement).
- Migrations à déployer DANS L'ORDRE (prod = phase8B) : colonnes guardées (Client.lastActivityAt + User 8D×5 + 8D2×2) → `phase8G-migration.sql` ×2 → `phase8D-migration.sql` ×2 → garde FTS à chaque étape
- Script : `deploy-vps/phase8G8D-deploy.sh` (pré-vol sha256 → backup T0 → migrations guardées → swap sibling → `HPP_COMMIT=phase8D` + pm2 save → smoke 15 points → sceau QR avant/après → rollback prêt)
- Toute gate échouée = ABORT + rollback automatique

## 6. Écarts documentés

1. Menu « Envoyer un email » dans la fiche client (`clients/[id]`) : non re-câblé (patch 8G perdu, page existante modifiée par ailleurs) — le composer reste accessible depuis `/gestion/emails`. Restaurable en 8H si souhaité.
2. UI `/gestion/containers` (8B) : perdue avec l'incident FS et non reconstruite (aucune route/e2e active ne la référence ; la lib cron `hpp-containers.ts` est restaurée). Hors périmètre smoke 8D.
3. Baseline résiduelle : cf. §2 écart documenté.
