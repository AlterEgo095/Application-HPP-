# PHASE 7.5 NOTES — ADMIN SUPER POUVOIRS (Application autonome)

**Date** : 2026-12-21 · **Durée réelle** : 1 session agent · **Statut** : ✅ LIVRÉ (dev + tests) — déploiement staging/prod à planifier
**Prérequis** : docs/PHASE_7_5_PLAN.md (conditions d'entrée + décisions D-P7.5-1..8)

---

## 1. Livré par GAP

### GAP-ADMIN-1 — Staff management ✅
**Service** : `src/lib/hpp-staff.ts` (100 % lines)
**API** (ADMIN only, audit systématique) :
- `GET /api/gestion/users` — liste filtrable (rôle, actif/inactif, recherche, tri lastLogin/name/role)
- `POST /api/gestion/users` — création (password temp **16 chars** 4 classes garanti, retour **UNE SEULE FOIS** ; mode INVITATION → 503 `SMTP_DORMANT` tant que B-5 ouvert)
- `GET /api/gestion/users/[id]` — détail + sessions actives + 10 dernières actions
- `PATCH /api/gestion/users/[id]` — nom/email/rôle/téléphone
- `POST .../reset-password` — temp 16 chars + `tokenVersion++` + révocation refresh + retour unique
- `POST .../deactivate` / `.../reactivate` — `tokenVersion++` + traçabilité (`deactivatedBy`, `deactivationReason`)
- `POST .../logout` — force logout (Phase 6 conservé)
- `GET .../sessions` + `DELETE .../sessions/[sid]` — sessions = RefreshToken actifs (D-P7.5-2), révocation unitaire audité

**Protections (interdits 2/3/4 respectés)** : `LAST_ADMIN_PROTECTION`, `SELF_DEACTIVATION_FORBIDDEN`, `SELF_ROLE_CHANGE_FORBIDDEN` (400 + audit).
**Login** : `lastLoginAt/lastLoginIp` tracés à chaque connexion GESTION.
**UI** : `/gestion/more/users` — recherche, filtres (chips), swipe gauche = désactiver (motif), swipe droite = reset, FAB création, détail BottomSheet (sessions révoquables, actions récentes, reset/désactiver/réactiver/force-logout), `PasswordRevealDialog` (affichage unique + copie).
**Composants** : `staff-card.tsx`, `staff-create-sheet.tsx`, `staff-detail-sheet.tsx`, `password-reveal-dialog.tsx`.

### GAP-ADMIN-2 — Audit viewer global ✅
**Service** : `src/lib/hpp-audit-viewer.ts` (97.4 % lines) — pagination **cursor/keyset** (jamais offset, D-P7.5-5), 100/page.
**API** : `GET /api/gestion/audit` (filtres combinables : acteur/action/entité/entityId/période/search/critical), `GET /api/gestion/audit/export` (CSV ≤ 10 000 lignes, rate limit 1/min, audit `AUDIT_EXPORTED`), `GET /api/gestion/audit/facets` (actions+counts, entités, staff).
**Actions critiques** (highlight rouge) : SCOPE_VIOLATION, LOGOUT_GLOBAL, INVOICE_VOIDED, PAYMENT_CANCELLED, STAFF_DEACTIVATED, FORCE_LOGOUT, STAFF_PASSWORD_RESET.
**UI** : `/gestion/audit` — filtres BottomSheet (quick periods 24h/7j/30j/90j/tout, toggle critiques), infinite scroll (IntersectionObserver), meta JSON expandable, export CSV.
**Indexes Prisma ajoutés** : `[actorId]`, `[action]`, `[actorId, createdAt]`.

### GAP-ADMIN-3 — Settings entreprise (résout B-7) ✅
**Modèle** : `CompanyConfig` (key unique, type STRING/TEXT/NUMBER/BOOLEAN/ENUM, category COMPANY/LEGAL/PAYMENT/BRANDING/SYSTEM, required, enumValues, validation regex).
**Seed** : **21 configs** (`prisma/seed.ts`) — NIF/RCCM/adresse/raison sociale/CGV/**numéros de paiement VIDES** (required=true) : la direction les saisit elle-même dans l'UI.
**Service** : `src/lib/hpp-company-settings.ts` (100 % lines) — validation par type + regex, `getCompanyData()` cache 60 s invalidé sur écriture, bulk transaction (partiel : valides appliquées, invalides rejetées avec raison), audit `SETTINGS_UPDATED`.
**API** : `GET /api/gestion/settings` (groupé + flag `missing`), `GET/PATCH /api/gestion/settings/[key]`, `POST /api/gestion/settings/bulk`, `GET /api/gestion/settings/legal-status` (staff, warning émission).
**UI** : `/gestion/more/settings` — 5 sections, badge « ⚠ Requis » si vide, validation regex temps réel, save par catégorie, note immuabilité LEGAL, banner récap config complète/incomplète.
**Intégration PDF** : `hpp-pdf.tsx` — les 3 renderers reçoivent `company` depuis `getCompanyData()` ; bandeau `NifWarningBanner` si `legalIncomplete` ; **PDFs déjà émis jamais régénérés** (testé). `hpp-company.ts` conservé comme fallback.
**Warning UI émission** : `/gestion/invoices/[id]` — bandeau ambre avant `doIssue` si NIF/RCCM manquants (testé e2e).

### GAP-ADMIN-4 — Reports & Analytics ✅
**Service** : `src/lib/hpp-reports.ts` (100 % lines) — périodes `3m/6m/12m/all/custom`, séries mensuelles **sans trous**, exclusions CANCELLED/VOID systématiques.
**API** (ADMIN + COMMERCIAL) : `/api/gestion/reports/revenue` (total, moyenne, tendance %, devises), `/top-clients` (CA facturé, payé, % recouvrement, expéditions), `/shipments` (volume, top destinations, top transporteurs, modes), `/payment-methods` (M-Pesa/Orange/Airtel/Virement/Cash/%, montants), `/export` (CSV rate-limité 1/min + audit `REPORT_EXPORTED`).
**UI** : `/gestion/reports` — Recharts (bar revenus, bar horizontal top clients, bar + pie destinations, pie méthodes), KPI cards, sélecteur période BottomSheet, export CSV par section.

### GAP-ADMIN-5 — System health ✅
**Service** : `src/lib/hpp-system.ts` (96.8 % lines).
**API** (ADMIN) : `GET /api/gestion/system/health` (DB+latence, disque, uptime, version/commit/node, intégrations sentry/smtp/push/r2 actives-dormantes selon env, notifications PENDING, last_cron), `POST /run-cron` (même logique que /api/cron/daily + audit `CRON_DAILY` → alimente last_cron), `POST /run-backup` (`deploy-vps/backup.sh`, timeout 120 s, log renvoyé), `POST /run-purge` (+ audit `PURGE_MANUAL`).
**UI** : `/gestion/more/system` — 4 sections (santé, intégrations, file, actions admin), backup log affiché.

---

## 2. Découvertes & correctifs d'exécution

| Constat | Correctif | Impact |
|---|---|---|
| Rendu PDF imbriqué dans `$transaction` : `getCompanyData()` (nouvelle dépendance du render) se bloquait sur le verrou d'écriture SQLite (58 s par émission) | `prewarmCompanyCache()` appelé HORS tx avant issue/void/sendQuote (D-P7.5-8) | **58 s → 0,5 s** ; pattern applicable à toute future lecture dans une tx |
| Collision `PDF_ALREADY_FROZEN` après rollback tx (fichier écrit non annulable → numéro « empoisonné ») | Retry de séquence max 5 dans `issueInvoice` + timeout tx 20 s → 60 s | Émission robuste aux incidents, zéro numéro perdu |
| Tests e2e : TOTP staff = enrôlement à la 1re connexion (secret inconnu du run précédent) | Secret TOTP **fixe** pour l'ADMIN e2e et le COMMERCIAL e2e (helpers-p75.ts, posés via Prisma) ; global-setup résilient ; **jamais de reset mid-suite** (les sessions storageState restent valables) | Suite reproductible, sessions stables |
| Rate limit login 5/min → 429 en cascade pendant les suites | `auth-login` suit `CompanyConfig.rate_limit_login` (D-P7.5-7, défaut 5, borné 1-100) | Feature produit + tests scalables |
| `.env` sans `HPP_AUTH_SECRET` → 500 login après redémarrage dev | Secret ajouté au `.env` dev (48 chars) | Correction environnement |
| Écran d'enrôlement TOTP jamais affiché : la route renvoie l'enrôlement en HTTP 200 + `ok:false`, mais `login/page.tsx` testait `!res.ok` avant le corps → branche « succès » + rebond (vérifié navigateur + **confirmé sur le bundle prod déployé**, inspection chunk 2026-12-22) | `data.totpEnrollment` vérifié AVANT `res.ok` dans `submit()` + UX sans QR (consigne, bouton **Copier** la clé, note codes de secours) | Enrôlement in-app fonctionnel au déploiement 7.5 ; en attendant, pré-enrôlement hors-ligne via `admin-access-reset-prod-minimal-v2.sh` (D-P7.5-ADMIN-ACCESS (e)-(g)) |

## 3. Tests

**Vitest** : **441/441 verts** (baseline 365 + 76 nouveaux) — fichiers ajoutés :
- `tests-unit/staff.test.ts` (21) — password 16 chars 4 classes, protections, tokenVersion, révocations, audit
- `tests-unit/audit-viewer.test.ts` (15) — cursor sans overlap/trou, filtres combinés, export CSV, facettes
- `tests-unit/company-settings.test.ts` (19) — validation par type/regex, cache invalidé, bulk partiel, **immuabilité PDFs**, bandeau NIF
- `tests-unit/reports.test.ts` (13) — périodes, agrégations, exclusions CANCELLED/VOID, % recouvrement
- `tests-unit/system.test.ts` (8) — santé, intégrations selon env, queues, cron/purge/backup

**Coverage nouveaux services (v8, lines)** : staff **100 %** · company-settings **100 %** · reports **100 %** · audit-viewer **97,4 %** · system **96,8 %** — tous ≥ 80 %.

**Playwright** : **34/34 verts** (17 Phase 2 + 17 Phase 7.5 + 2 health bonus) — `tests-e2e/07..11-*` :
- 07 staff (5) : création→login, reset (ancien 401/nouveau OK), désactivation→401, self-deactivate/role 400, COMMERCIAL 403 UI+API
- 08 audit (4) : 50+ lignes, filtre action, filtre critical, COMMERCIAL 403
- 09 settings (5) : NIF via UI→toast+API, émission→hash figé malgré update, immuabilité ancienne facture, warning NIF vide, COMMERCIAL 403
- 10 reports (3) : 4 sections+données, période→barres, export CSV contenu
- 11 system (2) : health + intégrations + queues, forcer cron→toast+last_cron

## 4. Bundle / budget

Aucune dépendance ajoutée (recharts, zod, otplib, rate-limiter-flexible déjà présents). Pages admin légères (Recharts chargé par la page reports uniquement, même pattern lazy que le dashboard). À mesurer au build prod avant déploiement (budget 200 KB gzip/route inchangé).

## 5. Sécurité — récap

- Tous les endpoints admin : `withGestion(['ADMIN'])` (reports : `['ADMIN','COMMERCIAL']` ; legal-status : tout staff en lecture seule).
- Password temp : 16 chars crypto-aléatoires (4 classes), bcrypt(10), jamais stocké en clair, jamais ré-exposé (réponse unique).
- Toute mutation staff → `tokenVersion++` + révocation refresh tokens.
- Protections : dernier ADMIN actif, self-deactivate, self-role-change → 400 codes explicites + audit.
- Audit global : ADMIN only, cursor pagination, export rate-limité, `AUDIT_EXPORTED` tracé.
- Settings : validation type + regex, `required` vide → badge UI + bandeau PDF, immuabilité PDFs émis prouvée par test.
- Health actions (cron/backup/purge) : ADMIN + audit dédié.

## 6. Reste à faire (hors périmètre dev)

1. **Direction** : saisir NIF/RCCM/raison sociale/adresse/CGV/numéros de paiement dans `/gestion/more/settings` (5 min) → **B-7 clôturé**. *(2026-12-22 : page déployée en prod + 21 configs seedées — saisie direction en attente)*
2. ~~Déploiement : staging → prod~~ **FAIT (2026-12-22)** — prod = Phase 7.5 (`HPP_COMMIT=phase7.5`), migration additive transactionnelle (`deploy-vps/phase75-migration.sql`), seed CompanyConfig, smoke complet, sceau QR intact — cf. DECISIONS_LOG D-P0-PHASE8 (e).
3. **Ratification** direction : D-P7.5-1..8 (DECISIONS_LOG §8).
4. Device tests (7.15) inchangés.
5. ~~Accès ADMIN direction~~ **FAIT** : replay prod exécuté (D-P7.5-ADMIN-ACCESS-A1 (h)) puis build 7.5 déployé ; mode différé TOTP ADMIN actif (`HPP_TOTP_DEFERRED=1`, audit `TOTP_DEFERRED_LOGIN`, D-P0-TOTP-DEFER) jusqu'à récupération du téléphone direction — retrait de la variable = retour TOTP strict (clé base32 déjà livrée reste valide).
