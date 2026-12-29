# PHASE 8C NOTES — Mass Messaging + Welcome Back

Date : 2026-12-23 · Statut : **développé-testé-vert en sandbox · déploiement prod prêt (kit fourni)**

## 1. Gate R-1 — DRIFT DÉPENDANCES FERMÉ (preuves chiffrées)

| Item | Avant | Après | Preuve |
|---|---|---|---|
| `next` | `^16.1.1` → résolu **16.1.3** | **16.5.3 exact** (aligné prod, pas de caret) | `bun.lock` : `"next@16.5.3"` unique · `node_modules/next` = 16.5.3 |
| `next-auth` | présent (^4.24.11), 0 import | **retiré** (0 occurrence bun.lock) | grep src/tests/scripts/prisma = 0 · `npm ls` extraneous purgé |
| `npm audit --production` | 1 critical / 15 high / 8 moderate (lock stale) | **0 critical / 0 high / 0 moderate (1 low `diff`)** | json metadata post-fix |
| TSC / Lint | 0 / 0 | **0 / 0** | gates re-run après chaque modif |
| Vitest / Playwright | 441 / 36 | **441 / 36** (baseline intacte) | run complet |
| Détail toolchain | — | `eslint-config-next` figé **16.1.3** + `eslint-plugin-react-hooks` pin **7.0.1** (dette : règles v7.1 `set-state-in-effect` → D-P8C-8) | rollback ciblé conforme « si une gate casse » |

Corrections sécurité R-1 (D-P8C-9) : `prisma` CLI → devDependencies (runtime n'importe que `@prisma/client` — vérifié grep) + 9 overrides transitives (`defu ^6.1.7`, `deepmerge-ts ^8.0.3`, `effect ^3.22.6`, `js-cookie ^3.0.8`, `lodash/lodash-es ^4.18.1`, `picomatch ^4.0.7`, `prismjs ^1.30.0`, `source-map-js ^1.3.0`) · package-lock.json régénéré (backup pré-R-1 dans `backups/r1-gate/`).

## 2. Incident environnement (traité AVANT code 8C)

- **`db/custom.db` corrompue** (SQLITE_CORRUPT Tree 40, index désynchronisés) découverte au gate Playwright R-1 → récupération ligne-à-ligne FK-off (`scripts/db-recover-phase8c.mjs`) : **2878 lignes, 0 sautée, 0 orphelin FK, integrity ok** · snapshot corrompu en quarantaine `backups/db-corrupt-phase8c-20261223/` · swap propre + re-run : **36/36 Playwright verts**.
- **`HPP_AUTH_SECRET` perdue du `.env`** (incident déjà documenté PHASE_7.5) → restaurée (48+ chars) · documented IN-01.

## 3. 8C-1 — Modèle + Service (livré)

- **Prisma additif** (`prisma/schema.prisma`) : `MassMessage` (référence unique MSG-YYYY-NNNN, category/title/content/channels/targetType/targetData, sentAt/sentBy, recipientCount/sentCount/failedCount) · `SavedRecipientList` (D-P8C-6, soft-delete `deletedAt`) · `Notification.category` (défaut SYSTEM) + 2 index D-P8C-7. `db:push` dev + test-custom.db ✓.
- **`src/lib/hpp-sequence.ts`** : type `MSG` → `{model:'massMessage', field:'reference', prefix:'MSG'}` (self-heal CORR-1 hérité).
- **`src/lib/hpp-rate-limit.ts`** : bucket `mass-message` 5/60 (D-P8C-5).
- **`src/lib/hpp-mass-message.ts`** : enums stricts (D-P8C-1/2/3) · `resolveRecipients` (5 cibles, filtrage actifs/archivés, breakdown filtered) · `previewMassMessage` (count + sample 5 + delivery estimé push/email) · `sendMassMessage` (tx atomique : séquence → MassMessage → batch Notification chunks 100 IN_APP + EMAIL defer PENDING · push fire-and-forget HORS tx · audit `MASS_MESSAGE_SENT`) · re-check `expectedCount` → `COUNT_DRIFT` · rate limit 5/min/user → `RATE_LIMIT` · `massErrorRes` mapper HTTP.
- **Tests** : `tests-unit/hpp-mass-message.test.ts` — **31/31 · couverture 94.4% stmts / 86.8% branches / 96.4% lignes** (≥85% requis). Cleanup étendu (massMessage + savedRecipientList).

## 4. 8C-2 — API + UI Wizard (livré)

**API (7 routes, toutes `withGestion(['ADMIN','COMMERCIAL'])`) :**
1. `GET /api/gestion/messages-bulk` (liste paginée + filtre catégorie)
2. `POST /api/gestion/messages-bulk/preview` (obligatoire, rate 5/min)
3. `POST /api/gestion/messages-bulk/send` (re-check expectedCount, rate 5/min, audit)
4. `GET /api/gestion/messages-bulk/[id]`
5. `GET /api/gestion/messages-bulk/recipients-preview` (comptage live wizard)
6. `GET/POST /api/gestion/recipient-lists` (canonicalisation clientIds actifs + audit CREATED)
7. `GET/PATCH/DELETE /api/gestion/recipient-lists/[id]` (DELETE = soft, audit SOFT_DELETED)

**UI :** `/gestion/messages-bulk` (liste + filtres catégorie + pagination) · `/gestion/messages-bulk/new` (wizard 4 étapes : catégorie → contenu → cible → confirmation ; preview obligatoire ; confirmation par saisie du count) · `/gestion/more/recipient-lists` (CRUD éditeur BottomSheet) · câblage `/gestion/more` (section Communication, sonde RBAC silencieuse — masquée pour OPERATIONS).

**Composants** (`components/hpp/mass-message/`) : wizard, category-picker (4 couleurs), content-editor (canaux IN_APP fixe), target-selector (5 types + comptage live debouncé), recipient-preview (count/sample/delivery), send-confirmation-dialog, mass-message-row, recipient-list-editor.

**Playwright 5/5** (`tests-e2e/12-mass-message.spec.ts`) : S1 admin ALL_CLIENTS wizard complet + réception DB · S2 TAG comptage exact (preview sans envoi) · S3 COMMERCIAL 200 · S4 OPERATIONS 403 sur les 4 endpoints (avec enrôlement TOTP D5) · S5 client reçoit la notification via portail (isolation clientId).

## 5. 8C-3 — Welcome Back Option A (livré)

- **`src/lib/hpp-welcome-back.ts`** : 0 PII (lastPage/lastAction/timestamp/dismissedAt) · `classifyEntry` (<24h RETURN_SOON / 24h-7j RETURN_LATER / >7j NONE / horloge futur → NONE) · `routeActionLabel` (35 mappings + fallback neutre) · read/write défensifs (Safari privé, JSON corrompu → silencieux).
- **`src/hooks/use-welcome-back.ts`** (D-P8C-10) : capture continue de la dernière page (lire-avant-écrire, ordre garanti) · dismiss par session (sessionStorage) · dismissedAt en localStorage.
- **Composants** (`components/hpp/welcome-back/`) : layer (monté dans les 2 layouts) + toast (auto-dismiss 6s + compteur unread via API EXISTANTE) + ResumeCard — tous en `next/dynamic` (lazy).
- **Playwright 4/4** (`tests-e2e/13-welcome-back.spec.ts`) : W1 <24h toast+card · W2 24h-7j activités (0 PII vérifié : pas de `@`) · W3 dismiss respecté au reload · W4 >7j rien.
- **Vitest 12/12** (`tests-unit/hpp-welcome-back.test.ts`) : TTL, horloge, mapping, storage défensif.

## 6. 8C-4 — Polish + métriques

- **Bundle** (méthode HTML first-load, gzip, build prod `HPP_DIST_DIR=.next-prod-local`) : `/gestion/messages-bulk` **229.5 KB** · `/gestion/messages-bulk/new` (wizard) **250.3 KB** · `/portail/home` **232.0 KB** · baseline pré-8C même méthode : quotes 236.5 / scan 232.5 / login 225.4 → **delta 8C ≈ +14 KB** (wizard). Chunks propres 8C (lazy wizard+welcome-back) ≈ **44 KB gzip** hors chemins critiques. ⚠️ Budget 200 KB : dépassement **préexistant au socle** (React 19 + Next 16 ≈ 140 KB incompressible, cf. LIGHTHOUSE_REPORT §bundle) — re-décision budget proposée direction (D-P8C-11 ⏳).
- **Build prod standalone : 0 erreur** (toutes routes 8C présentes, TSC du build actif).
- **Lighthouse** : sandbox instable (précédent NO_FCP documenté) — voir BLOCKERS BL-8C-4 ; métriques de substitution fournies.
- **Docs** : RBAC_MATRIX §Phase 8C (7 endpoints) · DECISIONS_LOG D-P8C-1..11 · BLOCKERS BL-8C-1..4.

## 7. Checklist test devices réels (à exécuter par la direction — 2 min)

1. iPhone Safari → login gestion → `/gestion/messages-bulk/new` → wizard complet jusqu'à confirmation (stepper lisible ? clavier ne masque pas le champ titre ? BottomSheet listes OK ?)
2. Android Chrome → même parcours (cible TAG + comptage live)
3. Les 2 → dismiss ResumeCard → navigation → pas de re-toast dans la session
4. Les 2 → `/portail/home` → toast/absence conforme à l'ancienneté (timer test via localStorage si besoin)

## 8. Déploiement prod (kit prêt — exécution direction avec VPS_PASS)

1. Build tarball : `HPP_DIST_DIR=.next-prod-local bun run build` puis pack standalone (pattern 8A — chemins protégés db/uploads/invoices)
2. `export VPS_PASS=…` → upload `phase8C-migration.sql` + `phase8C-deploy.sh` + tarball → `bash /tmp/phase8C-deploy.sh`
3. 6 gates ABORT intégrés : QR sha256 avant/après · disque ≥5 Go · backup T0 + integrity · migration additive vérifiée · swap sibling + smoke (`commit:phase8C`, messages-bulk 200) · QR restarts inchangés
4. **Rollback** : `mv /opt/HPP-APP/next-prev-8A → next` + restore `db-pre-phase8C-<ts>.db` (app stoppée) — procédure en tête du script
5. QR scellé : `20232949…16a3f6f3` vérifié avant ET après par le script (jamais touché)

## 9. État final des gates (sandbox)

| Gate | Résultat |
|---|---|
| TSC | **0 erreur** |
| Lint | **0 erreur / 0 warning** |
| Vitest | **484/484** (441 baseline + 31 mass + 12 welcome) |
| Playwright | **45/45** (36 baseline + 5 mass + 4 welcome) — cible GO atteinte |
| Couverture service 8C | 94.4% stmts / 86.8% branches / 96.4% lignes |
| npm audit --production | 0 critical / 0 high / 0 moderate (1 low diff) |
| QR scellé (sandbox proxy) | qr.hpph.net 200 OK 0.94 s · DB prod jamais montée ici |

## 10. Interdits 8C — conformité

| Interdit | Statut |
|---|---|
| Mass message sans preview | ✅ preview obligatoire (wizard + re-check serveur expectedCount) |
| Sans audit MASS_MESSAGE_SENT | ✅ writeAuditLog systématique (+ RECIPIENT_LIST_*) |
| Sans rate limit 5/min | ✅ bucket `mass-message` sur preview ET send |
| Send sans re-check count | ✅ COUNT_DRIFT → 400 (testé) |
| PII en localStorage | ✅ 0 PII (lastPage/lastAction/timestamp/dismissedAt seulement, testé W2) |
| Toast spam | ✅ TTL ancienneté strict + dismiss sessionnel + auto-dismiss 6s |
| OPERATIONS sur messages-bulk | ✅ 403 prouvé e2e (4 endpoints) + section UI masquée |
| Valeurs hors enums | ✅ zod strict + `superRefine` cibles (tests) |
| Hard delete | ✅ MassMessage immutable ; SavedRecipientList soft-delete |
| qr.hpph.net touché | ✅ jamais monté en écriture ici ; gate sha256 dans le script de deploy |
