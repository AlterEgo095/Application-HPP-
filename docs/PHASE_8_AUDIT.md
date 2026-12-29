# PHASE 8 AUDIT — Analyse d'impact

> **Livrable §18 du PROMPT PHASE 8** — produit avant toute ligne de code (règle d'or §15).
> Date : 2026-12-22 · Méthode : 5 tâches d'exploration/vérification parallèles (baseline locale, scellé VPS, cartographie backend, cartographie frontend, snapshot rollback).
> Périmètre de vérification : code local `/home/z/my-project` + prod VPS (`hpph.net`, `/opt/HPP-APP`) + staging VPS (`/opt/HPP-APP-staging`) — **0 écriture destructive** (backups créés uniquement).

---

## 1. Baseline (avant Phase 8)

### 1.1 Tests

| Suite | Attendu | Mesuré | Verdict |
|---|---|---|---|
| **Vitest** | 441/441 | **441/441** (30 fichiers, 24.6 s) | ✅ OK |
| **Playwright** | 36/36 | **35/36** (chromium v1260 installé) | ⚠️ 1 échec — dérive données, pas une régression (voir 1.2) |
| **Lint** | 0 erreur | 0 erreur / 5 warnings (directives eslint-disable inutiles + 1 jsx-a11y alt-text `hpp-pdf.tsx:56`) | ✅ OK |
| **TSC** | 0 erreur | **6 erreurs** (voir 1.3) | ❌ dette préexistante |
| **npm audit** | 0 vuln | **34 vulns** (critical 3, high 19, moderate 10, low 2) | ❌ plan de remédiation requis |

### 1.2 Échec Playwright unique (préexistant, hors Phase 8)

`tests-e2e/08-admin-audit.spec.ts:39` — « ADMIN filtre critical=true » : la DB dev contient 6 lignes d'audit historiques (`ADMIN_CREATED`×1, `ADMIN_PASSWORD_RESET`×1, `ADMIN_TOTP_RESET`×3, `PASSWORD_CHANGE`×1) dont les actions sont critiques côté serveur (`hpp-audit-viewer.ts` CRITICAL_ACTIONS) mais absentes de l'allowlist du test. **Cause : dérive test↔données, pas un bug produit.** Correction au démarrage 8A (ajouter les 4 actions à l'allowlist du spec — elles sont légitimes).

### 1.3 Dette TSC (6 erreurs, préexistantes)

- 5 × `src/lib/hpp-company-settings.ts` (lignes 195/207/229/261/263) : narrowing `ConfigType` vs type Prisma string.
- 1 × `.next-prod-local/types/validator.ts` : types générés obsolètes → exclure `.next-prod-local` de `tsconfig.json`.
- **À corriger avant la 1ère ligne de code 8A** (§13.2 exige tsc 0).

### 1.4 Environnement (anomalies corrigées pendant l'audit — env only, zéro code)

- `HPP_AUTH_SECRET` était absente du `.env` dev → réajoutée (48 chars, valeur non imprimée). Conforme à la remédiation déjà documentée (`PHASE_7_5_NOTES.md:63`).
- `package-lock.json` généré (`npm i --package-lock-only`) → `npm audit` désormais exécutable (déverrouille le gate §1.3).

### 1.5 Scellé QR (§1.3)

| Item | Résultat |
|---|---|
| sha256 `/opt/HPP-QR/data/hpp.db` | `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` — **MATCH ✅** |
| `pm2 hpp-qr` | online, **0 restart**, uptime 9 j |
| `https://qr.hpph.net/` | **200** |

### 1.6 Backup DB prod disponible (§1.3)

| Backup | Chemin | Taille | sha256 |
|---|---|---|---|
| **Prod** | `/opt/HPP-APP/db/custom.db-pre-phase8-20261222T071719Z` | 581 632 B | `979911af…227c61a9` |
| **Staging** | `/opt/HPP-APP-staging/db/custom.db-pre-phase8-staging-20261222T071719Z` | 557 056 B | `0f1f4b71…3c4c67a8d` |
| Source locale (hors secrets) | `backups/src-pre-phase8-20261222T071246Z.tar.gz` | 34.1 MB | `c3bd00b1…f93aba` |
| DB dev locale | `backups/db-pre-phase8-20261222T071251Z.db` | 1.27 MB | `c1174642…77e6da` |

Méthode : API `sqlite3` backup (coffre-fort sur DB live), `quick_check=ok` sur les 2 backups VPS.

### 1.7 État prod / staging (constat d'entrée)

| Item | Prod (`hpph.net` / `hpp-app`) | Staging (`hpp-app-staging`) |
|---|---|---|
| Health | `/` 200 · `/api/health` 200 · `/login` 200 | DNS **absent** (`staging.hpph.net` ne résout pas) — vhost nginx présent |
| Build | **Phase 7** — route 7.5 `/api/auth/gestion/password` → **404** (contrôle : `/api/health` en POST → 405, donc la sonde est fiable) | Build inconnu publiquement (DNS) |
| Schéma DB | Phase 7.5 ✅ (`totpSecret`, `tokenVersion`, `retryCount`, `sentAt`) — 27 tables | ⚠️ Phase 7 **incomplète** (`retryCount`/`sentAt` absents), 27 tables |
| PM2 | online, 3 restarts, uptime 11 h | online, 3 restarts, uptime 36 h |
| DB | `custom.db` 581 KB (WAL 395 KB) | `custom-dev.db` 462 KB + **0-byte `custom.db` parasite root-owned** |

**⇒ Écart majeur : le code 7.5 (login + enrôlement TOTP + route password + SecuritySection) n'est PAS déployé en prod.** Le build prod = Phase 7. La DB prod a les colonnes (migration appliquée), donc le déploiement du build 7.5 est sans migration risquée.

---

## 2. Cartographie existante

### 2.1 Routes API — 156 fichiers · 196 handlers (GET 86 · POST 79 · PATCH 17 · DELETE 13 · PUT 1)

Gardes : `withGestion` ×107 fichiers · `withClientScope` ×34 · `withAnySession` ×4 · public/auth/cron/health = reste.

**AUTH (7)** — register (rate 5/min/IP, dedupe, audit `REGISTER` + notify `CLIENT_PENDING`) · gestion/login (bcrypt, **TOTP enrôlement obligatoire ADMIN 1ère connexion**, rate `auth-login` dynamique via CompanyConfig) · gestion/logout · **gestion/password** (7.5, absent prod) · portail/login (Client ACTIVE exigé) · portail/logout · refresh (rotation, JWT 2 h).

**PUBLIC (2)** — quote-request (rate 10/min/IP + honeypot + timing ≥3 s, réf `HPP-YYYY-NNNN` atomique, dedup, notify staff) · health.

**CRON (1)** — `/api/cron/daily` Bearer ≥24 chars → expireDueQuotes + overdue invoices + overdue followups + purge.

**OFFLINE (1)** — `/api/offline/conflicts` (`OFFLINE_CONFLICT`, last-write-wins).

**GESTION (106 fichiers / 142 handlers)** — résumé par domaine :
- CRM clients : CRUD + notes + tags + followups + timeline + merge + bulk ×5 + import/export CSV + preview impersonation (rate 60/min, audit obligatoire) + my-clients.
- Commerce : quotes (CRUD + send/resend/accept/refuse/cancel/duplicate/to-order/pdf + bulk ×2 + export) · orders (CRUD + confirm/start/deliver/cancel/invoice) · invoices (DRAFT→ISSUED→VOID immuable, numéro à l'émission, pdfHash figé, bulk ×2, **void mono = tout staff vs bulk void = ADMIN** — asymétrie à corriger) · payments (+ cancel **ADMIN only**, recalcul amountPaid).
- Logistique : shipments (CRUD + transitions COLLECTED→IN_TRANSIT→CUSTOMS→DELIVERED + cancel + events + export) · scan/[reference].
- Support : claims (+ message/resolve/reject) · messages (+ SSE stream + attachments) · documents (ClamAV optionnel, soft delete, download audité) · followups.
- Admin : reports ×4+export (ADMIN+COMMERCIAL) · audit + facets + export (**ADMIN**) · settings CompanyConfig (**ADMIN**) · users + sessions + deactivate/reactivate/reset-password/force-logout (**ADMIN**) · system health + run-cron/purge/backup (**ADMIN**).

**PORTAIL (39 fichiers / 43 handlers)** — toutes `withClientScope` (clientId issu du JWT uniquement, jamais du body ; audit `SCOPE_VIOLATION` auto) : me · shipments · orders · quotes (+accept/refuse/pdf) · invoices (+pdf) · payments · documents (isInternal=false) · claims · messages (SSE + 5 PJ/25 Mo) · notifications · push subscribe/unsubscribe/vapid (`withAnySession`) · profile (password, sessions, webauthn ×5).

### 2.2 Modèles Prisma — 28 modèles (SQLite, **aucun dossier `prisma/migrations/`**, workflow `db push`)

| Modèle | Champs |clientId direct | Rôle / remarques |
|---|---|---|---|
| User | 18 | ✓ (0..1) | role string (ADMIN/COMMERCIAL/OPERATIONS/CLIENT), TOTP, tokenVersion |
| Client | 19 | racine | PENDING/ACTIVE/REJECTED, soft-archive |
| QuoteRequest | 21 | ✗ | pipeline public, self-dedup |
| Quote / QuoteLine | 29/7 | ✓/via | DEV-YYYY-NNNN, PDF figé + hash |
| Order / OrderLine | 24/7 | ✓/via | CMD-YYYY-NNNN |
| Invoice / InvoiceLine | 29/7 | ✓/via | FAC-YYYY-NNNN, DRAFT/ISSUED/VOID, pdfHash, voidPdf |
| Payment | 18 | ✓ | PAY, 6 méthodes, COMPLETED/CANCELLED |
| Shipment / ShipmentEvent | 23/8 | ✓/via | EXP, machine à états, events isPublic |
| Document | 17 | ✓ | 7 docTypes, soft delete, isInternal |
| Claim | 14 | ✓ | REC |
| Notification | 11 | ✓ | ⚠️ **aucun index** |
| MessageThread / Message | 10/7 | ✓/via | ⚠️ Message **aucun index** |
| ClientNote / ClientTag / FollowUp / ClientMergeLog | 9/7/12/8 | ✓ | CRM |
| SequenceCounter | 4 | ✗ | DEV/CMD/EXP/FAC/REC/QRC/PAY |
| PushSubscription / RefreshToken | 8/7 | ✗ | ⚠️ pas d'index userId |
| WebAuthnCredential / WebAuthnChallenge | 9/7 | ✗ | TTL 5 min |
| AuditLog | 9 | ✗ | 5 index |
| CompanyConfig | 12 | ✗ | config éditable ADMIN |

**Nouveaux modèles Phase 8 (tous additifs, sans conflit de nom)** : DocumentTemplate, DocumentSignature, DocumentHeader (8A) · Container, ContainerGroup, GroupMember (8B) · MassMessage (8C) · UserConsent + enrichissement User (8D) · TextTemplate, TextVersion (8E) · CustomFieldDefinition, CustomFieldValue (8F) · NoteComment, NoteReaction, EmailLog (8G). **→ 13 nouveaux modèles + 3 champs User** — vérifié sans collision avec les 28 existants.

### 2.3 Services métier (`src/lib/` — 51 fichiers)

Moteurs : hpp-auth (JWT jose + refresh rotation + tokenVersion) · hpp-rbac (withGestion/withClientScope/withAnySession) · hpp-audit + hpp-audit-viewer · hpp-rate-limit (memory, `auth-login` dynamique 5/min/IP) · hpp-notify + hpp-push (VAPID, fire-and-forget) · **hpp-pdf.tsx (@react-pdf/renderer : `renderQuotePdf`, `renderInvoicePdf`, `renderVoidInvoicePdf`)** · hpp-company-settings (CompanyConfig + cache) · hpp-company (const statique fallback) · hpp-storage (fichiers figés + sha256) · services commerce (quote/invoice/order/payment/shipment/claim/message) · hpp-sequence (numérotation atomique) · hpp-dedupe · hpp-client-merge · hpp-document-service · hpp-webauthn · hpp-offline (D19 client) · hpp-system (health/cron/purge/backup) · hpp-reports · hpp-csv.

**🔴 Découverte critique : `hpp-mailer.ts` N'EXISTE PAS** alors que `PHASE_7_NOTES.md` le déclare « livré + déployé » (`sendEmail`, `deliverEmailNotification`, `retryPendingEmails`, `renderEmailTemplate`). Aucun import, aucun `nodemailer`, `notify()` n'envoie rien, le cron ne fait pas de retry. **La queue EMAIL (`Notification.deliveryStatus=PENDING`) s'accumule sans expéditeur.** → Prérequis direct de 8G (composer email) et de la Phase 7 monitoring SMTP. Dérive docs/code à consigner dans INCIDENTS.md.

### 2.4 Composants UI — 52 shadcn primitives + 64 custom + 5 landing

Design-system spec Phase 8 : **24/25 présents** (vérifié chemin par chemin). Absent : `ClaimRow` (2 interfaces inline dupliquées dans gestion/portail claims). `SkeletonList` exporté par `empty-state.tsx` ; `MessageBubble`/`MessageComposer` logés dans `ui/` (à replacer éventuellement). Hooks : use-toast, use-mobile, use-realtime-stream (SSE backoff 3/10/30 s).

### 2.5 Pages — 58 (gestion 32 · portail 19 · auth 2 · public 5)

Layouts 7. Dashboard staff = seul RSC du métier. PWA : manifest + `sw.js` (precache shell, network-first /api GET, SWR assets, push handlers) — enregistrement SW **uniquement via `/app`** ; ⚠️ le SW precache `'/offline'` qui **n'existe pas**.

### 2.6 Tests

- Vitest 30 fichiers / 441 scénarios exécutés (commerce 46, format 23, auth 21, staff 21, csv 20, documents 19, company-settings 19, shipments 18, claims-messages 16, rbac 15, audit-viewer 15, webauthn 14…). Coverage v8 configurée sur `src/lib/hpp-*.ts(x)`.
- Playwright 11 specs / 36 tests (worker 1, mobile-chromium 390×844, fr-FR, storageState staff).
- ⚠️ Aucun script npm `test`/`test:e2e` (lancers directs npx) — à formaliser en 8A.

### 2.7 Notifications — 18 points de déclenchement / 24 call sites (baseline « 12 » sous-estimée)

Types : SHIPMENT_STATUS · QUOTE_SENT (×2) · QUOTE_ACCEPTED · QUOTE_REFUSED · QUOTE_EXPIRED · QUOTE_EXPIRING · INVOICE_ISSUED · INVOICE_OVERDUE (×2) · INVOICE_PAID · PAYMENT_RECORDED · PAYMENT_CANCELLED · ORDER_UPDATED (⚠️ seul delete/draft notifie — confirm/start/deliver/cancel non) · CLAIM_NEW (×2) · MESSAGE_NEW · FOLLOWUP_OVERDUE · QUOTE_REQUEST_NEW · CLIENT_PENDING. Bug mineur : `hpp-claim-service.ts:89` notifySafe avec `clientId: undefined` (ligne orpheline). Mécanisme : IN_APP `SENT` + EMAIL `PENDING` (⚠️ jamais expédiée — cf. 2.3) + push VAPID.

### 2.8 RBAC — matrice actuelle (4 rôles)

| Domaine | ADMIN | COMMERCIAL | OPERATIONS | CLIENT |
|---|---|---|---|---|
| Gestion lecture | ✅ | ✅ | ✅ | ❌ |
| Écriture commerce | ✅ | ✅ | ✅ | ❌ |
| Écriture CRM clients | ✅ | ✅ | ❌ | ❌ |
| Actions ADMIN (users/settings/audit/system/payment-cancel/bulk-void) | ✅ | ❌ | ❌ | ❌ |
| Portail (scope clientId forcé) | ❌ | ❌ | ❌ | ✅ |
| Push (`withAnySession`) | ✅ | ✅ | ✅ | ✅ |

Enforcement 3 niveaux : middleware edge (cookies/scope grossier) → guards par handler (avec audit `SCOPE_VIOLATION`) → `getSession()` revalide tokenVersion/isActive/role. Question 8B : `CONTAINER_MANAGER` = nouveau rôle ou réutilisation `OPERATIONS` ? (recommandation : réutiliser OPERATIONS + flag dédié `Container.depotManagerId`, pas de 5e rôle).

### 2.9 withClientScope — couverture

`src/lib/hpp-rbac.ts` — clientId **exclusivement du JWT**, audit `SCOPE_VIOLATION` auto. Non paramétré par modèle : le `where: { clientId }` est fait dans chaque handler. Couverts : Shipment, Order, Quote(+pdf), Invoice(+pdf), Payment, Document, Claim, MessageThread/Message, Notification, WebAuthnCredential, RefreshToken, User. **Phase 8 → étendre aux handlers containers/groups/consents/welcome-back/custom-field-values** (checklist par endpoint + test E2E isolation).

### 2.10 AuditLog — 92 actions écrites

11 CRITICAL_ACTIONS dont 3 réservées jamais écrites (`ADMIN_PASSWORD_RESET`, `ADMIN_TOTP_RESET`, `ADMIN_CREATED`). Phase 8 ajoutera ≈ 30 nouvelles actions (TEMPLATE_*, SIGNATURE_*, CONTAINER_*, GROUP_*, MASS_MESSAGE_*, CONSENT_*, AI_*, EMAIL_SENT, TEXT_*, CUSTOMFIELD_*, NOTE_COMMENT_*, AUTO_ARCHIVE…) → ~122. Aucune collision.

### 2.11 Bundle / perf

`next.config.ts` : standalone + headers sécurité globaux (HSTS 2 a, CSP, XFO DENY). Dynamic imports : 14 call sites (vaul, recharts, sheets clients). **Budget 200 KB gzip : 15/18 routes à 206–217 KB (dépassement 4–8 % documenté D-P7-3)** — socle React 19 + Next 16 ≈ 180 KB. Lighthouse Phase 7 : A11y ≥96, BP ≥93, Perf 48–99 (variance VPS/CF).

### 2.12 Offline (D19)

`hpp-offline.ts` : `cachedFetch` network-first + IndexedDB `hpp-cache` (TTL : shipments 1 h, quotes/invoices 30 min, messages 15 min, notifs 5 min) · queue `hpp-offline-queue` (5 types de mutation, MAX_RETRIES 5, backoff 3/10/30/60 s, conflits → `/api/offline/conflicts`). Cache séparé `hpp-crm` (20 clients). `OfflineBanner` monté dans layouts gestion+portail. **8H = extension naturelle (nouveaux types de queue + TTLs).**

---

## 3. Analyse d'impact par sous-phase

| Sous-phase | Fichiers impactés (vérifiés) | Breaking possible | Mitigation |
|---|---|---|---|
| **8A** Templates + Signature | `hpp-pdf.tsx` (renderQuotePdf/renderInvoicePdf — @react-pdf/renderer, PAS pdfkit), `hpp-company-settings.ts`, nouveaux services templates | Génération PDF change | Fallback comportement actuel si aucun template ACTIVE. **PDFs émis immuables** (pdfHash figé Phase 3). Preview endpoint séparé. Signature overlay PNG + sha256. Test E2E sur facture Phase 3. |
| **8B** Conteneurs/Groupes | +Shipment (relation containerId), +Client (relation groups), Notification (nouveau trigger GROUP_*) | Migration additive ; Shipment.clientId déjà présent → portail scope OK | Soft-delete (`archivedAt`) + audit. Migration testée sur copie prod. `withClientScope` sur les 3 endpoints portail. Cron auto-archive via `/api/cron/daily` existant. |
| **8C** Mass Messaging | Notification (type MASS), User | Additif | Nouvelles tables + endpoints. **Prérequis : hpp-mailer manquant** (2.3) → email channel = stub jusqu'à SMTP. Preview obligatoire (count). Rate 5/min/user. |
| **8D** Tracking + AI | User (+3 champs), UserConsent (nouveau), `lib/hpp-ai-assistant.ts` (nouveau) | Migration additive | Consentement granulaire 4 types → aucune collecte sans grant. **Zéro PII au LLM** (contexte synthétique : counts/agrégats uniquement). Provider : D-P8-1 (Groq recommandé — API externe joignable depuis le VPS ; l'alternative SDK LLM du sandbox ne fonctionne que dans l'environnement de dev, pas en prod VPS). Fallback rule-based si quota/refus réseau. |
| **8E** Rich Text | Quote.notesPublic, Invoice.notesPublic, ClientNote | TEXT déjà strings SQLite (pas de migration de type requise) | TipTap lazy-loaded (~15-20 KB, page-specifique). **DOMPurify avant stockage**. Variables résolues **côté serveur** à la génération PDF. TextVersion = historique restaurable. |
| **8F** Custom Fields | Client, Quote, Shipment, Order (valeurs par table générique) | Additif | 2 tables génériques. Validation par type (8 types). ADMIN écrit définitions, staff remplit valeurs. FTS5 : SQLite l'inclut en standard — index séparé + requêtes paramétrées (pas d'injection). |
| **8G** Never Leave App | Notification, ClientNote, AuditLog + **hpp-mailer (à créer)** | Nouveaux endpoints | **Prérequis bloquant : créer `hpp-mailer.ts`** (nodemailer + queue + retry cron) sinon composer email = 503 SMTP_DORMANT. Recherche globale : LIKE + index d'abord, FTS5 ensuite. CommandPalette lazy. Rate email 10/min. |
| **8H** Offline étendu | hpp-offline.ts, sw.js | Extension | Ajouter types de queue (confirm-deposit, consent, mass-draft, container transitions) + TTLs. Corriger aussi : precache `/offline` inexistant + enregistrer le SW au boot (pas seulement `/app`). |

---

## 4. Points de vigilance transverses

- [x] `withClientScope` : étendre à containers, groups, consents, welcome-back, custom-field-values — **clientId jamais lu dans le body** (pattern actuel conservé).
- [x] RBAC : réutiliser `OPERATIONS` + `depotManagerId` plutôt que créer un 5e rôle (décision D-P8-5 proposée).
- [x] AuditLog : ~30 nouvelles actions prévues, aucune collision avec les 92 existantes.
- [x] Notifications : 18 triggers existants — les 8 nouveaux (GROUP_DEPOSIT_READY, GROUP_ARCHIVED, MASS_*, AI_*, EMAIL_*) passent tous par `notifySafe()` → zéro casse.
- [x] Templates PDF : `hpp-company-settings.getCompanyData()` déjà async + cache → `DocumentTemplate` s'override **sans casser** CompanyConfig ; fallback const statique conservé.
- [x] Design system : 24/25 composants réutilisables confirmés ; créer uniquement les 26 composants listés §11.2 ; extraire `ClaimRow` partagé en passant.
- [x] Bundle : pattern lazy déjà en place (14 call sites) — tout composant lourd (TipTap, Leaflet, CommandPalette) en `next/dynamic` ; re-mesure post-build.
- [x] PWA : sw.js v2 en place ; corriger `/offline` manquant + enregistrement global au boot (part de 8H).
- [x] **QR scellé : aucun fichier de `/opt/HPP-QR` ne sera touché** — vérification sha256 avant/après chaque déploiement.
- [ ] **hpp-mailer.ts : créer avant 8G** (dormant réel, pas dormant documenté) — dérive docs/code à loguer dans INCIDENTS.md.
- [x] AI : contexte synthétique uniquement (counts/agrégats) ; audit `AI_CHAT_REQUEST` metadata-only ; provider externe joignable du VPS (Groq) — le SDK LLM du sandbox est une option dev-only.
- [x] Migrations : **workflow actuel = `db push` sans dossier migrations** — pour chaque sous-phase, script SQL additive versionné (`deploy-vps/phase8X-migration.sql`) + test sur copie prod (convention Phase 2 déjà éprouvée).

**Dette préexistante à traiter au démarrage (prérequis 8A, ~0.5 j)** :
1. TSC 6 erreurs → 0 (exclure `.next-prod-local` + fixer `hpp-company-settings.ts` narrowing).
2. Playwright 08-admin-audit → allowlist +4 actions critiques légitimes.
3. `npm audit` : `npm audit fix` (non-breaking) sur transitives ; décider upgrade `next` (16.1.x → dernière 16.x corrigeant la CVE) et `next-auth` 4.24.x → patch — **décision D-P8-6** (testé staging d'abord).
4. Toast double système (radix + sonner) → unifier sur sonner (décision légère, 8A).
5. Lint : nettoyer les 5 warnings.
6. Scripts npm `test` / `test:e2e` formalisés.

**Écarts infra prod/staging (décision direction)** :
- 🔴 **Prod = build Phase 7** (route 7.5 password → 404) alors que la DB prod a les colonnes 7.5. Le build 7.5 (login enrôlement TOTP + SecuritySection) doit être déployé en prod **avant** le cumul Phase 8 — recommandé comme prérequis P0 (sinon la prod diverge et le rollback 8X devient ambigu). Le déploiement est sans migration (colonnes déjà présentes).
- 🟠 `staging.hpph.net` : DNS absent (vhost nginx prêt) → demander l'enregistrement DNS à la direction OU décider de déployer 8A directement sur prod avec backup (convention phases 2-7 : staging d'abord). **D-P8-7**.
- 🟠 Staging DB : colonnes Phase 7 manquantes (`retryCount`/`sentAt`) → réaligner staging avant tout déploiement 8X sur staging.
- 🟠 Staging : `custom.db` 0-byte parasite root-owned à supprimer ; `/opt/HPP-APP/backups/` root-owned (vérifier les droits d'écriture backup).
- 🟠 Disque VPS 87 % (27 G libres) → purge ciblée recommandée avant la série de déploiements Phase 8 (D-P8-8).

---

## 5. Risques identifiés

| Risque | Prob. | Impact | Mitigation |
|---|---|---|---|
| Migration Prisma casse prod | Faible | Élevé | Scripts SQL additifs versionnés + test sur copie + backup pré-déploiement (déjà créés) |
| PDFs existants cassés par templates | Moyen | Élevé | Fallback obligatoire ; test E2E facture Phase 3 ; pdfHash immuable |
| Endpoints 8 sans `withClientScope` | Moyen | Critique | Checklist par endpoint + test E2E isolation A↔B par sous-phase |
| PII envoyée au LLM | Moyen | Critique | Contexte synthétique uniquement + test Vitest dédié payload (assertion zéro PII) |
| Géoloc/device sans consentement | Faible | Critique | Gate serveur : collecte refusée si `UserConsent.granted=false` (pas seulement côté UI) |
| Hard delete group/conteneur | Faible | Moyen | Soft-delete + audit + test |
| Bundle > 200 KB | Moyen | Moyen | Lazy load systématique + mesure post-build |
| Récidive INC-10 (statics 404) | Moyen | Élevé | Reprendre le script de build/vérif chunks éprouvé (convention Phase 7) |
| Groq quota/réseau | Moyen | Faible | Fallback rule-based (D-P8-1=C) + timeout + pas de PII de toute façon |
| FTS5 injection | Faible | Moyen | Requêtes paramétrées + index séparés |
| **Dérive prod (build ≠ code local)** | **Avérée** | Élevé | **P0 : déployer build 7.5 en prod avant 8A** (décision direction) |
| Disque 87 % | Moyenne | Moyen | Purge avant déploiements + monitoring df |
| Rate-limit en mémoire (reset au restart) | Faible | Faible | Acceptable mono-instance ; documenté |

---

## 6. Plan de rollback par sous-phase

Convention éprouvée Phases 2-7, conservée :

- [x] **Backup DB avant migration** : `custom.db-pre-phase8X-timestamp` (API sqlite3 backup, quick_check) — backups pre-Phase-8 **déjà créés** (1.6).
- [x] **Tarball source conservé** : `backups/src-pre-phase8-20261222T071246Z.tar.gz` (sha256 scellé) + un tarball par sous-phase livrée.
- [x] **Procédure documentée** : `docs/ROLLBACK_PHASE_8.md` à créer au démarrage 8A (template : swap standalone précédent conservé dans /tmp + `pm2 reload` + restore DB backup).
- [ ] **Test rollback exécuté ≥1× par sous-phase** — à faire à chaque déploiement (convention : le swap inverse est testé sur staging).
- [x] **QR scellé vérifié avant/après chaque déploiement** (sha256 + 0 restart + 200).

---

## 7. Recommandations

### 7.1 Ordre d'implémentation

Ordre du cahier des charges **confirmé** par l'audit : **8A → 8C → 8E → 8F → 8B → 8G → 8D → 8H** (8A critique légal ; 8C/8E rapides ; 8F CRM scalable ; 8B cœur métier complexe ; 8G dépend de hpp-mailer ; 8D dépend du provider LLM ; 8H final). Un prérequis **P0-READY** (~1-1.5 j) s'insère avant 8A :

1. **P0** : fix TSC + Playwright allowlist + `npm audit fix` + unification toasts + scripts npm test + nettoyage lint + INCIDENTS.md (dérive hpp-mailer) + décisions D-P8-1..8 + (si validé) déploiement build 7.5 en prod.
2. Puis 8A (3-4 j).

### 7.2 Fusion / simplification proposées

- 8B : réutiliser OPERATIONS + `depotManagerId` (pas de nouveau rôle).
- 8G : recherche globale en LIKE+index d'abord (FTS5 différé à 8F-bonus) — réduit le risque et la complexité.
- 8H : se limite aux 4 nouveaux types de queue + 3 TTLs — le reste existe (D19).

### 7.3 Points à clarifier avec la direction

1. **D-P8-1..4** (AI provider · consentement · auto-archive · tracking) — recommandations table §1.1 à trancher.
2. **D-P8-5** : pas de 5e rôle (recommandé : OPERATIONS + depotManagerId).
3. **D-P8-6** : stratégie npm audit (audit fix transitives oui/non ; upgrade next/next-auth maintenant ou différé).
4. **D-P8-7** : DNS staging.hpph.net à créer (direction) OU déploiements directs prod+backup.
5. **D-P8-8** : autorisation purge disque VPS (87 %).
6. **P0-prod** : déployer le build Phase 7.5 en prod (route password + TOTP enrôlement) — la DB prod est déjà prête. *Note : la restauration complète de la sécurité (TOTP direction) reste planifiée après récupération du téléphone, conformément à l'accord en cours.*
7. **Assets §1.2** : signature directrice (PNG ≥800px fond transparent), logos HPP (couleur/blanc/mono), valeurs Settings (NIF, RCCM, adresse, CGV, numéros paiement M-Pesa/Orange/Airtel/banque), textes consentement (valider §6.1), modèles documents existants, templates emails (optionnel).

---

## 8. GO / NO-GO Phase 8

- [x] Tous risques identifiés avec mitigation (§5)
- [ ] Décisions D-P8-1..8 tranchées (**direction**)
- [ ] Assets §1.2 fournis (**direction** — 8A ne peut livrer la signature/en-têtes sans signature PNG)
- [x] Audit produit (`docs/PHASE_8_AUDIT.md` — ce document)
- [x] Backup DB prod + staging + snapshot source disponibles
- [x] Scellé QR vérifié intact
- [x] Vitest 441/441
- [ ] Playwright 36/36 (35/36 — fix allowlist en P0)
- [ ] npm audit = 0 vuln (34 vulns — remédiation P0, décision D-P8-6)
- [ ] tsc 0 erreur (fix P0)
- [ ] Phase 7.5 déployée en prod **ou** décision explicite de travailler staging-first (🔴 build prod = Phase 7)

### **Verdict : NO-GO conditionnel — prêt au GO dès que** (a) les décisions D-P8 sont tranchées, (b) les assets arrivent, (c) le prérequis P0 (dette ~1 j) est exécuté. Aucune surprise bloquante découverte : la codebase est **prête structurellement** pour les 8 sous-phases (13 nouveaux modèles sans collision, 26 composants à créer identifiés, pattern withClientScope/audit/soft-delete/figeage PDF éprouvé).

**⚠️ Conformément au §18 : aucune ligne de code Phase 8 tant que ce document n'est pas validé par la direction.**
