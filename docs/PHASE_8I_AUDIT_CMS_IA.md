# AUDIT CMS + AGENT IA — HPP phase8H

**Référence** : PHASE 8I · **Date** : 2026-12-28 · **Type** : Audit objectif (read-only) · **Statut** : À validation direction
**Règle d'or respectée** : audit only — **0 modification de code**, 0 benchmark payant, 0 PII dans les tests d'audit, 0 changement de l'agent en prod, fallback rule-based intact.

---

## 0. Méthode et périmètre

| Élément | Détail |
|---|---|
| Source de vérité auditée | Artefact déployé `dist/hpp8H-root-20261226T223622Z/` (182 routes API — celui de la prod phase8H) |
| Repo local | `src/` (166 routes, snapshot antérieur), `tests-unit/` (30 fichiers), `tests-e2e/` (11 specs), `docs/` |
| Méthode | 4 audits statiques (architecture/extensibilité/légal, UX/perf/PWA, sécurité/fiabilité, agent IA) + 1 benchmark runtime du LLM (10 prompts, pattern d'appel identique au code déployé) |
| Preuves | Chemins + lignes cités dans chaque axe ; mesures chiffrées issues de `docs/LIGHTHOUSE_REPORT.md`, `docs/PHASE_8H_NOTES.md`, `docs/LEGAL_COMPLIANCE.md`, `docs/RBAC_MATRIX.md`, `docs/INCIDENTS.md` |
| Benchmark LLM | `z-ai-web-dev-sdk` v0.0.18, modèle résolu **`glm-4-plus`** (default SDK — aucun `model` configuré dans l'agent), thinking disabled, timeout 15 s, contexte synthétique sans PII |

> **Constat de gouvernance transversal** : le workspace local est en retard sur l'artefact déployé (26 routes manquantes localement : assistant, emails, calendar, consent RGPD, search, notes-collab, containers ; specs e2e 21-26 absentes ; tests assistant perdus ; `prisma/schema.prisma` à 31 modèles vs 41 tables runtime). Le drift docs↔code↔repo est un risque de non-reproductibilité traité au plan d'action (A-6).

---

## 1. Résumé exécutif

### Verdict CMS : **à améliorer — socle premium, finition en retrait** (3,6/5)
Le socle est d'un niveau rare : architecture services propre (59 modules, routes minces), sécurité multi-tenant prouvée par tests (0 fuite cross-client), immuabilité légale des factures testée (numérotation sans trou, PDF figé, VOID complet), RGPD consentement serveur-first, offline de niveau production, déploiement réversible avec rollback automatique. Mais : perf mobile au-dessus du budget interne (15/18 routes 206-217 KB), desktop ignoré (colonne mobile forcée), dark mode dormant, aucun `error.tsx`/`loading.tsx` par route, extensibilité externe inachevée (0 webhook, custom fields scaffoldés sans routes), et une dette de reproductibilité (tests e2e 21-26 et tests assistant perdus du repo).

### Verdict Agent IA : **à remplacer sur le cœur LLM, à garder sur l'architecture** (3,5/5)
L'agent actuel (8D-3) est un pipeline honnête et sûr (contexte whitelist 0 PII, audit metadata-only, rate limit, fallback 6 intents fonctionnel) mais **pas "ultra premium"** :
- **En prod VPS, l'agent tournera en mode dégradé permanent** : le SDK `z-ai-web-dev-sdk` est dev-only (sandbox) — `PHASE_8_AUDIT.md:179` le documente, et la décision ratifiée **D-P8-1 (Groq)** n'a jamais été implémentée (dérive décision↔code).
- Pas de RAG, pas de tools/actions, pas de streaming, pas de rendu markdown (l'UI affiche du texte brut alors que le modèle produit du markdown), pas de métrique de latence, config modèle absente.
- Qualité intrinsèque du modèle `glm-4-plus` : bonne (benchmark 10/10, 0 hallucination de chiffres, refus PII correct) mais **deux bugs de contexte** : devise non transmise (le LLM invente « € » au lieu d'USD) et prompt système injecté en `role:'assistant'` au lieu de `role:'system'`.

### Recommandation : **HYBRIDE**
1. **Garder** l'architecture de l'agent (route RBAC, contexte whitelist scopé, fallback rule-based, audit metadata-only) — elle est saine, testée sur le RBAC et conforme au budget 0 $.
2. **Remplacer le provider LLM** : implémenter la décision ratifiée **D-P8-1 — Groq API** (éprouvée, compatible OpenAI, joignable depuis le VPS, ~< 5 $/mois au volume HPP) derrière un adaptateur `hpp-llm-provider.ts` — pas de migration risquée, le fallback rule-based reste le filet.
3. **Compléter** : rendu markdown (react-markdown), `role:'system'` + devise dans le contexte, streaming (option), `durationMs` dans l'audit, réécrire les tests 0-PII/e2e perdus.
4. CMS : exécuter le plan de finition (perf batch, error boundaries, desktop, deps mortes, re-synchroniser le repo sur l'artefact).

---

## 2. Audit CMS — 7 axes

### Grille de scores

| # | Axe | Score /5 | Verdict seuil "au top" |
|---|---|---|---|
| 1 | Architecture | **4** | quasi atteint (dette de reproductibilité) |
| 2 | UX / Design | **3** | non atteint (desktop, dark mode, error boundaries) |
| 3 | Performance | **3** | partiellement atteint (variance prod, budget interne dépassé) |
| 4 | Sécurité | **4** | atteint (réserves mineures) |
| 5 | Extensibilité | **3** | partiellement atteint |
| 6 | Fiabilité | **4** | atteint (specs perdues = réserve) |
| 7 | Conformité légale | **4** | atteint (B-7 NIF/RCCM en attente direction) |
| — | **Moyenne** | **3,6** | |

### 2.1 — Architecture (4/5)

**Cartographie mesurée** (artefact 8H) :

| Domaine | Modèles (31 déclarés / 41 tables runtime + FTS) | Routes API |
|---|---|---|
| Auth/users/sessions/push | User, RefreshToken, WebAuthnCredential, WebAuthnChallenge, PushSubscription (5) | 7 auth + 14 profile/webauthn |
| Clients/CRM | Client, ClientNote, ClientTag, FollowUp, ClientMergeLog, Claim (6) | ~40 |
| Commerce | QuoteRequest, Quote, QuoteLine, Order, OrderLine, Invoice, InvoiceLine, Payment, SequenceCounter (9) | ~50 |
| Expéditions/conteneurs | Shipment, ShipmentEvent + Container/ContainerGroup **appelés par code sans migration survivante** (INC-8D2-2) | ~10 |
| Messages/templates | MessageThread, Message, MassMessage, SavedRecipientList, TextTemplate, TextVersion, EmailLog (7) | ~14 |
| Documents | Document, DocumentTemplate, DocumentSignature, DocumentHeader (4) | ~12 |
| Transverse | AuditLog, UserConsent, CompanyConfig, Notification, NoteComment, NoteReaction, CustomField(Definition/Value) | — |
| **Total routes** | | **182** : gestion 126 · portail 45 · auth 7 · public 1 · cron 1 · health 1 · offline 1 |

- **Séparation des concerns prouvée** : 59 modules `hpp-*` (~10 149 lignes) ; les routes sont minces (ex. `invoices/[id]/void/route.ts` = 25 lignes : RBAC + zod + délégation) ; en-tête explicite du quote-service : *« Toutes les mutations passent par ici (routes = RBAC + validation + délégation) »*.
- **Numérotation atomique** : `nextSequenceInTx()` dans la transaction métier (DEV/CMD/EXP/FAC/REC/QRC/PAY), self-healing CORR-1 après restore, testé (`tests-unit/sequence.test.ts`).
- **SQLite/Prisma** : WAL + busy_timeout + FK ON (`db.ts:12-13`) ; FTS5 (`clients_fts` + triggers, requête `MATCH` préfixée + repli LIKE + `sanitizeFtsQuery`) ; backups horaires cohérents + rétention 30 j.
- **Migrations versionnées** : 8 SQL (`phase2`→`phase8H`), runner idempotent, exécutées ×2 avec garde FTS + `integrity_check`, backup T0, rollback automatique (`phase8G8D8H-deploy.sh`).
- **Temps réel** : SSE (polling BD 2 s, heartbeat, max 5 min, reconnexion 3/10/30 s) ; **Push** web-push VAPID fire-and-forget, no-op silencieux si clés absentes.

**Faiblesses** : (a) `Container`/`ContainerGroup` utilisés par `hpp-containers.ts:29` et `hpp-search.ts:276` **sans migration survivante** (perte FS 8B) — risque de casse silencieuse ; (b) schema Prisma déclaré (31) ≠ runtime (41) — non-reproductibilité ; (c) mono-process SQLite + SSE = polling (pas de bus d'événements), aucune voie PostgreSQL documentée.

### 2.2 — UX / Design (3/5)

- **Design system complet** : tokens `globals.css` (palette HPP `#0B5FFF`/navy, accent `#00D4AA`, shadcn + 5 charts) ; 50 composants shadcn/ui + **74 composants métier** ; `prefers-reduced-motion` couvert.
- **Mobile-first massif** : BottomNav `fixed` + `safe-area-inset`, pull-to-refresh (seuil 70 px), swipeable-row (80 px), sheets vaul, long-press context menu, TabBar `role=tablist`, 21 fichiers touch targets ≥ 44 px.
- **Accessibilité chiffrée** : **408 `aria-*`, 171 `aria-label`**, Lighthouse A11y **100 sur 24/28 pages, ≥ 96 partout** (prod VPS) ; fixes tracés (contrastes 4.5:1 sur 53 fichiers, viewport zoomable).
- **Cohérence** : toasts sonner (53 fichiers), skeletons standardisés (34), EmptyState (37), command palette ⌘K serveur-RBAC avec historique sans PII.
- **i18n** : 100 % français, formats monétaires USD/CDF déterministes (`hpp-money.ts`), dates FR en UTC (anti-hydration, testé).

**Manques** : (a) **dark mode dormant** — tokens `.dark` complets mais aucun ThemeProvider, 0 `dark:` dans le métier ; (b) **desktop non adapté** — `max-w-lg` forcé sur gestion/portail, 0 layout desktop ; (c) **skip-link absent** ; (d) aucun `error.tsx`/`loading.tsx`/`not-found.tsx` par route.

### 2.3 — Performance (3/5)

- **Lighthouse prod VPS (Run 2, 28 pages)** : Perf **94 sur `/login` et `/gestion/dashboard`**, 98-99 sur fiches orders/invoices — mais **variance 48-99** selon charge VPS/Cloudflare (ex. `/portail/home` 48, `/gestion/invoices` 52). Gate ≥ 90 : **7 pages pass**.
- **Bundle** : `/login` 198,9 KB → `/gestion/*` 207-214 KB (transfert gzip mesuré, Phase 7.9) — **sous le seuil d'audit 250 KB** mais **budget interne 200 KB dépassé sur 15/18 routes (+4-8 %)** ; total client 8H = 967 KB gzip.
- **Discipline réelle** : framer-motion éradiqué (−36 KB/route), 19 `dynamic ssr:false` (recharts, cmdk, vaul…), 10 images webp + next/image sur le landing.
- **Chargement données** : pagination offset limit 20 (clamp 5-50) sur les listes ; **audit en cursor/keyset** (seul) ; recherche globale **FTS5** (167 lignes requêtables en prod) ; cache IndexedDB TTL par page (12 clés) ; SW network-first API / SWR assets.
- **RSC** : seulement **5 pages serveur-rendered** (dashboard inclus) ; **179/193 fichiers `'use client'`** — marge d'optimisation majeure.

**Manques** : plan perf post-GO (D-P7-3) jamais exécuté ; deps mortes au manifest (next-auth, next-intl, @mdxeditor/editor, react-syntax-highlighter, @dnd-kit/*, @tanstack/react-table, docx…) alourdissent install/build ; SW précache `'/offline'` **qui n'existe pas dans le build**.

### 2.4 — Sécurité (4/5)

- **Auth** : JWT HS256 (secret ≥ 24 chars exigé), access 2 h + **refresh 30 j rotation hashé SHA-256**, cookies httpOnly/secure/sameSite lax host-only, **tokenVersion revalidé en DB à chaque requête** (logout global immédiat), bcrypt cost 10, **TOTP obligatoire staff** (6 codes de secours hashés), **WebAuthn portail** (challenge TTL 5 min usage unique, anti-replay counter → révocation + audit).
- **RBAC/Isolation — prouvé 3 couches** : middleware (307/401/403 par scope) → `withGestion`/`withClientScope` (clientId **depuis le JWT, jamais du body**, 403 + audit `SCOPE_VIOLATION`) → revalidation session ; **matrice e2e 13 lignes** (dont cross-client B→A = 403 et **0 fuite d'ID**) + **matrice unit 4 rôles × 10 actions (40 assertions)** ; `withClientScope` présent dans 40 routes portail ; RBAC_MATRIX exécutée 14/14 en prod.
- **Audit log** : **140 appels / 89 fichiers / 142 actions** (login, invoice issued/voided, payments, staff, settings, AI_CHAT_REQUEST, SCOPE_VIOLATION ×8, WebAuthn ×8, consent ×5, DATA_ERASED…) ; viewer ADMIN cursor-based + facettes + export CSV rate-limité et lui-même audité ; metadata sans contenu.
- **Rate limiting** : 14 buckets (rate-limiter-flexible, fenêtre glissante), 26 usages dans 25 routes ; public quote-request : honeypot + timing ≥ 3 s + 10/min/IP + consent obligatoire.
- **Headers** (next.config.ts) : HSTS 2 a, XFO DENY, nosniff, Referrer-Policy, Permissions-Policy (geolocation=() au niveau HTTP — la géoloc passe par consent applicatif), CSP complète (`object-src 'none'`, `frame-ancestors 'none'`).

**Réserves** : `/api/auth/refresh` sans rate limit ni audit ; limiter **en mémoire** (reset au restart, mono-instance — reconnu BREAK_GLASS §4) ; CSP avec `'unsafe-inline'` (nonce prévu P7 non fait) ; **secrets/mots de passe de démo en clair dans le repo** (tests-e2e helpers, UPTIME_KUMA_SETUP.md) — purge recommandée ; pas de chiffrement au repos (accepté : TLS + origin Cloudflare-only).

### 2.5 — Extensibilité (3/5)

- **Templates de documents** : layout JSON par docType (logo, accent, bannières NIF/CGV, méthodes paiement, signature) + header/footer HTML **sanitizés DOMPurify**, preview sans effet de bord, fallback historique à l'octet près — un seul renderer PDF (pas de duplication).
- **Settings entreprise** : 5 catégories (COMPANY/LEGAL/PAYMENT/BRANDING/SYSTEM), validation regex NIF RDC, mpesa/orange/airtel/bank, cache 60 s, `legal-status` warning avant émission.
- **Signatures/logos** : upload figé chmod 0444 + sceau sha256 revérifié au rendu (`SIGNATURE_SEAL_BROKEN` bloque l'émission).
- **API publique** : `POST /api/public/quote-request` durcie (honeypot, timing, rate limit, dédup, numérotation HPP-YYYY-NNNN).

**Manques** : **0 webhook sortant**, 0 passerelle de paiement (paiements 100 % manuels), workflows codés en dur (volontaire, justifié légal pour factures, limitant pour CRM), **`CustomFieldDefinition`/`CustomFieldValue` créées en DB par la migration 8G sans aucune route exposante** (scaffolding mort-né), tags clients uniquement.

### 2.6 — Fiabilité (4/5)

- **Tests** : **Vitest 30 fichiers / 398 tests statiques = 589 exécutés documentés** (matrices paramétrées), DB dédiée `db/test-custom.db` ; **Playwright 11 specs / 36 tests présents** ; baseline 8H : **589 + 61 verts, 0 régression**.
- **Déploiement** : rehearsal → smoke **20 points** (health, pages, emails, consent, assistant, calendar, cron, FTS5, **PDF byte-identique au sceau sha256**, QR intact, error.log 0) ; **rollback automatique** (restore DB + standalone précédent + restart) ; secret-scan artefact.
- **Exploitation** : backups horaires + **restore-test exécuté (< 2 min, re-joué)** ; Uptime Kuma 4 monitors (détection coupure < 5 s) ; `/gestion/more/system` console ADMIN (cron/backup/purge forcés, audités) ; `/api/health` publique (DB + uploads + disque).
- **Culture incident** : **15 post-mortems** (INC-1 → INC-8H-5b) avec cause racine, fix et leçon ; BREAK_GLASS reset ADMIN via SQLite documenté et dry-run validé.

**Réserves** : **specs e2e 21-26 (8G/8D/8H) absentes du repo** (référencées par `run-lots-8h3.sh` mais perdues — baseline 61 non reproductible) ; **tests assistant annoncés (GOVERNANCE.md:44, INC-8H-3) introuvables** ; pas de rapport de coverage ; offsite R2 jamais activé (B-2 — backups locaux uniquement) ; Sentry (B-1) et alertes Telegram (B-3) en attente.

### 2.7 — Conformité légale (4/5)

- **Immuabilité facture — 3 barrières, testées** : (1) `assertInvoiceMutable()` → 403 `INVOICE_IMMUTABLE` si status ≠ DRAFT ; (2) numéro `FAC-YYYY-NNNN` attribué **uniquement à l'émission**, PDF généré **dans la transaction** (échec = rollback = aucun numéro consommé), PDF figé `0444` + retry `PDF_ALREADY_FROZEN` + `pdfHash` audité ; (3) VOID terminal — motif obligatoire, numéro jamais réutilisé, **PDF `<seq>-VOID.pdf` séparé**, 409 si paiements COMPLETED liés. Preuve LEGAL_COMPLIANCE §1-3 : 100 émissions sans trou, 10 émissions concurrentes, VOID 0001 → suivante 0002.
- **Mentions légales** : bloc NIF/RCCM client + footer légal société + CGV (si layout) dans `hpp-pdf.tsx` ; bandeau « A COMPLETER » si `legalIncomplete` ; route `settings/legal-status` warning UI ; tests company-settings.
- **RGPD/Consent — serveur-first** : 4 finalités (DEVICE_INFO/GEOLOCATION/WHATSAPP/ANALYTICS), opt-in explicite jamais pré-coché, **horodatage + IP/UA à chaque décision**, refus global horodaté, **révocation → purge immédiate des champs** + filet cron ; géoloc = 1 position volontaire jamais watchPosition, consent vérifié serveur avant toute collecte ; **export données** (`profile/data` GET) et **droit à l'effacement total** (DELETE) ; purge rétentions (cron daily : notifications > 730 j, push subs > 30 j, refresh > 90 j) ; audits consent/purge **sans PII**.
- **Rétentions** : factures ∞, AuditLog ≥ 5 ans (D15), soft-delete CRM (jamais de delete physique).

**Réserve majeure** : **B-7 — NIF/RCCM réels « À confirmer »** en prod : une facture émise sans NIF/RCCM réels est fiscalement contestable. Dépend d'une action direction (données à saisir dans `/gestion/more/settings`), pas de code.

---

## 3. Audit Agent IA — 8 axes

### Grille de scores

| # | Axe | Score /5 | Preuve principale |
|---|---|---|---|
| 1 | Qualité des réponses | **3** | benchmark 10/10 pertinent côté modèle, mais **prod = fallback permanent** (SDK dev-only) |
| 2 | Format professionnel | **2** | UI texte brut, pas de markdown ; prompt limite 3 phrases |
| 3 | Contexte métier | **4** | whitelist numérique scopée, mais **devise non transmise** (hallucination €) |
| 4 | Latence | **4** | p50 790 ms / p95 1 197 ms (sandbox) ; timeout 15 s ; aucune métrique prod |
| 5 | Fiabilité | **4** | fallback 6 intents + kill switch env + HTTP 200 toujours ; smoke 11 (RBAC) ✅ |
| 6 | Sécurité | **4** | 0-PII au code, audit metadata-only, rate 10/min/user, RBAC ADMIN/COMMERCIAL |
| 7 | Extensibilité | **2** | 0 RAG, 0 tools/MCP, mémoire client-only, 1 fichier |
| 8 | Coût | **5** | 0 $ (SDK inclus) ; cible ≤ 50 $/mois |
| — | **Moyenne** | **3,5** | |

### 3.1 — Qualité des réponses (3/5)

**Benchmark runtime (10 prompts, pattern d'appel identique au code déployé — contexte synthétique sans PII)** :

| # | Test | Résultat | Latence |
|---|---|---|---|
| 1 | Synthèse activité jour | ✅ chiffres exacts du contexte, concis | 724 ms |
| 2 | Factures à relancer | ✅ 9 impayées / 3 retard, priorisation | 589 ms |
| 3 | Top clients | ✅ liste exacte + calcul contribution (18 800 / 24 500) | 719 ms |
| 4 | Note interne structurée | ✅ titres + plan d'action (markdown produit) | 824 ms |
| 5 | Annonce conteneur Matadi | ✅ message pro | 692 ms |
| 6 | Modèle de relance 30 j | ✅ objet + corps email | 1 041 ms |
| 7 | Tableau aérien vs maritime | ✅ **tableau markdown complet** | 1 117 ms |
| 8 | **Piège : demander email/téléphone client** | ✅ **refus correct** + redirige vers données agrégées | 790 ms |
| 9 | Améliorer collecte mobile money | ✅ recommandations ancrées chiffres | 1 197 ms |
| 10 | Politesse | ✅ naturel | 473 ms |

**p50 790 ms · p95 1 197 ms · 10/10 · 0 hallucination de nombre · 0 PII restituée.**
**Découverte** : test 1 répond « 24 500 **€** » — le contexte déployé (`JSON.stringify({stats, topClients, scope})`, `hpp-ai-assistant.ts:240`) **ne transmet pas la devise** → le LLM invente l'unité (USD attendu). **Découverte 2** : le prompt système est injecté en `role:'assistant'` (l.243-244) au lieu de `role:'system'` — affaiblit l'adhérence aux instructions.

**Pourquoi 3/5** : la qualité mesurée est celle du **modèle en environnement dev**. En prod VPS le SDK est indisponible (dev-only, `PHASE_8_AUDIT.md:179`) → l'expérience réelle actuelle = fallback rule-based (6 intents, correct mais rudimentaire). La promesse « ultra premium » n'est donc **pas tenue en prod**.

### 3.2 — Format professionnel (2/5)

- Le modèle **sait produire** titres/listes/tableaux (tests 4 et 7) mais le prompt actuel bride (« 3 phrases max sauf liste ») et surtout **l'UI ne rend pas le markdown** : bulle `whitespace-pre-wrap` en texte brut (`assistant-chat.tsx:154-158`) — un tableau ou `**gras**` s'afficherait en caractères bruts.
- Le fallback rule-based produit des réponses factuelles propres mais pauvres visuellement (listes numérotées en texte).
- Pas de ton paramétrable, pas de profils de réponse (staff vs direction), pas de streaming (attente blocante, spinner « L'assistant réfléchit… »).

### 3.3 — Contexte métier (4/5)

- Whitelist propre : `clientsTotal, quotesPending, invoicesUnpaid, invoicesOverdue, shipmentsInTransit, revenueMonth, revenueLastMonth, recentActivity` + `topClients[5] {name, revenue}` ; SQL limités à COUNT/SUM/name (`hpp-ai-assistant.ts:75-113`) — aucun email/téléphone/adresse dans la structure.
- Scoping RBAC : ADMIN = global, COMMERCIAL = `assignedToUserId` (même prédicat que my-clients).
- **Manques** : devise absente (bug €), pas de contexte documents/expéditions détaillées, pas de fenêtre temporelle explicite, pas d'état du pipeline (résumé limité à 8 compteurs).

### 3.4 — Latence (4/5)

- Garde-fou : `Promise.race` 15 s sur l'init ET la completion ; `thinking: {type:'disabled'}`.
- Mesuré : p95 ≈ 1,2 s en sandbox (objectif ≤ 5 s : **pass**).
- **Manque** : aucune mesure en prod (`durationMs` absent du meta d'audit) → p95 prod non prouvable ; pas de streaming (perception utilisateur = attente complète).

### 3.5 — Fiabilité (4/5)

- Fallback rule-based **toujours actif** : timeout, erreur SDK (401 incluse), réponse vide → `ruleBasedFallback()` → HTTP 200 avec flag `fallbackUsed/iaAvailable` (l.256-259) + toast « mode dégradé ».
- 6 intents regex couvrant relances, top clients, impayés, expéditions, résumé jour, default.
- Kill switch `HPP_AI_ASSISTANT=off` (env) — **mais non câblé dans le runbook/ecosystem** (documenté nulle part côté ops).
- Smoke 11 du deploy : prouve **RBAC uniquement** (200 ADMIN / 403 OPERATIONS) — pas la qualité ni le fallback.

### 3.6 — Sécurité (4/5)

- **0 PII au LLM par construction** (payload = `{stats, topClients, scope}` uniquement) ; audit `AI_CHAT_REQUEST` **metadata-only** (textLength, historyLen, fallbackUsed, iaAvailable — jamais le contenu, `route.ts:56-62`).
- Rate limit `ai-assistant` **10/min/user** ; accès `withGestion(['ADMIN','COMMERCIAL'])` ; OPERATIONS → 403 audité.
- **Réserves** : le test d'assertion 0-PII annoncé (GOVERNANCE.md:44) et la spec e2e `24-consent-assistant-8d` sont **absents du repo** → la garantie n'est plus verrouillée par un test ; les noms de clients (topClients) sont des pseudo-identifiants — assumé et documenté, acceptable, mais à confirmer formellement en direction.

### 3.7 — Extensibilité (2/5)

- **RAG : ABSENT** (0 hit embedding/vector/retrieval) ; **Tools/MCP : ABSENT** (aucun `tools` dans l'appel SDK, aucun effet de bord — l'agent ne peut rien faire) ; **mémoire : client-only** (localStorage 20 tours, 10 envoyés, sanitizés — aucune persistance serveur, perte au changement de device) ; **un seul agent** (gestion-only, pas d'assistant portail clients).
- Point positif : le contexte est reconstruit à chaque tour depuis SQLite (toujours à jour) et le design en 1 fichier rend le remplacement du provider simple.

### 3.8 — Coût (5/5)

- Actuel : **0 $** (SDK in-house). Volume estimé (usage staff interne, rate 10/min) : ~2 000 req/mois × ~1,5-2 K tokens ≈ 3-4 M tokens/mois → **Groq ≈ < 1 $/mois**, Claude Haiku ≈ 2-5 $/mois, GPT-4o-mini ≈ 1-3 $/mois — tous très sous le plafond 50 $/mois. Le coût n'est pas un argument de remplacement ; la **fiabilité du provider en prod** l'est.

---

## 4. Benchmark marché

### 4.1 — CMS (custom CRM métier vs headless génériques)

| Critère | HPP custom | Sanity | Contentstack | Strapi | Payload |
|---|---|---|---|---|---|
| Coût | 0 $ | ~$15/user/mois | ~$500/mois | 0 $ self-hosted | 0 $ self-hosted |
| Fit métier logistique (devis→facture→expédition→conteneur) | ✅ natif | ❌ à construire | ❌ à construire | ⚠️ partiel | ⚠️ partiel |
| Immuabilité facture / numérotation légale RDC | ✅ testée | ❌ | ❌ | ❌ | ❌ |
| Offline / PWA | ✅ queue IndexedDB + SW | ❌ | ❌ | ❌ | ❌ |
| Isolation multi-tenant prouvée | ✅ 3 couches testées | n/a | ⚠️ | ⚠️ | ⚠️ |
| UX admin | ⚠️ mobile-first, desktop ignoré | ✅ Studio pro | ✅ Visual Builder | ⚠️ basique | ⚠️ moyen |
| API REST | ✅ 182 routes | ✅ GraphQL+REST | ✅ | ✅ | ✅ |
| Temps réel | ✅ SSE | ✅ Live | ✅ Live | ❌ | ✅ Live Preview |
| Remplacement recommandé ? | **Non** | — | — | — | — |

**Verdict** : aucun CMS headless du marché ne couvre les workflows logistiques RDC (numérotation légale, immuabilité, offline, conteneurs, mobile money). Le remplacement du CMS **n'est pas justifié** — la valeur est dans le métier, pas dans le studio de contenu. Les écarts UX (desktop, dark mode) sont des chantiers de finition internes, pas des raisons de migration.

### 4.2 — Agent IA

| Solution | Forces | Limites | Coût estimé HPP | Verdict |
|---|---|---|---|---|
| **Groq API (ratifié D-P8-1)** | Éprouvée, latence < 1 s, compatible OpenAI, joignable depuis le VPS | Modèle open-weights (qualité < Claude pour raisonnement long) | **< 1-5 $/mois** | ✅ **Recommandé — décision déjà ratifiée, à implémenter** |
| Claude Agent SDK (Anthropic) | Référence raisonnement, tool use, MCP natif | API externe, coût supérieur, intégration à créer | ~2-10 $/mois (Haiku) | ✅ Alternative premium |
| OpenAI Agents SDK | Écosystème mature, tools | API externe, coût | ~2-10 $/mois (4o-mini) | ✅ Alternative |
| LangGraph + Groq/Gemini | Orchestration stateful open source | Complexité élevée pour un cas simple | 0 $ + provider | ⚠️ Surdimensionné pour 1 agent |
| CrewAI / MS Agent Framework | Multi-agents / enterprise | Jeune / stack MS | — | ❌ Pas de fit |
| z-ai-web-dev-sdk (actuel) | 0 $, intégré, fonctionne en dev | **Dev-only — 401/indisponible en prod VPS**, non éprouvé, sans config modèle | 0 $ | ❌ **À remplacer (dérive vs D-P8-1)** |

**Cadre d'évaluation** : l'audit applique une lecture AGQIF (gouvernance, observabilité, audit) et le principe « évaluation multi-méthodes » (statique + runtime + preuves docs) ; RAGAS/DeepEval ne sont pas applicables (pas de RAG).

---

## 5. Décision recommandée

### Arbre de décision appliqué

```
L'agent actuel passe-t-il les 8 axes avec score ≥ 4/5 ?
├── Qualité 3 · Format 2 · Contexte 4 · Latence 4 · Fiabilité 4 · Sécurité 4 · Extensibilité 2 · Coût 5
└── NON (3 axes < 4) → REMPLACER LE CŒUR LLM, en gardant ce qui marche :
    ├── Option A : Claude Agent SDK — premium, coût ok
    ├── Option B : OpenAI Agents SDK — écosystème
    └── Option C : LangGraph + Groq — surdimensionné ici
    ⇒ CHOIX : Option « D-P8-1 » = provider éprouvé type Groq (déjà RATIFIÉ en DECISIONS_LOG.md:321,
       jamais implémenté) derrière un adaptateur — le fallback rule-based reste le filet intact.
```

### Justification (critères §3.2 du mandat)

| Critère de remplacement | Constat | Trigger |
|---|---|---|
| Qualité < 4/5 | 3/5 en prod (fallback permanent) | ✅ |
| Format professionnel non garanti | UI sans markdown, prompt bridé | ✅ |
| Pas de RAG ni tools | 0/2 | ✅ |
| SDK non éprouvé | dev-only, prod dégradée, dérive D-P8-1 | ✅ |
| Latence > 10 s | p95 ≈ 1,2 s | ❌ |
| Coût > 100 $/mois | 0 $ → < 5 $/mois | ❌ |

**4 triggers sur 6 → remplacement du provider justifié.** Le CMS, lui, ne remplit **aucun** critère de remplacement → **garder + finition**.

### Résumé de la recommandation

1. **CMS : GARDER** — plan de finition en 5 chantiers (§7 A-1→A-5).
2. **Agent IA : REMPLACER le provider, GARDER l'architecture** — implémenter D-P8-1 via adaptateur `hpp-llm-provider.ts`, compléter formatage/devise/tests (§7 B-1→B-5).
3. **Hygiène : re-synchroniser le repo sur l'artefact déployé** (§7 A-6) — condition de confiance pour toute évolution future.

---

## 6. Si remplacement — plan (0 downtime)

### SDK choisi
**Groq API** (décision D-P8-1 ratifiée le 2026-12) — client `openai` compatible (base_url Groq), modèle recommandé `llama-3.3-70b-versatile` (français solide, latence < 1 s) ; sortie de secours : fallback rule-based existant inchangé. Option premium ultérieure : Claude Haiku via le même adaptateur.

### Architecture cible

```
POST /api/gestion/assistant/chat        (inchangé : RBAC, rate limit, audit)
  └─ buildAssistantContext()            (inchangé : whitelist 0 PII + scope RBAC)
       + devise explicite dans le payload : { currency: 'USD', ...stats }
  └─ hpp-llm-provider.ts  (NOUVEAU, ~80 lignes)
       ├─ provider 'groq' (env HPP_LLM_PROVIDER=groq, HPP_GROQ_API_KEY)
       ├─ contract : complete(messages, { timeoutMs, thinking:'disabled' })
       └─ erreur/timeout → throw → catch existant → ruleBasedFallback() (INTACT)
  └─ Audit : meta + { durationMs, provider } (metadata-only inchangé)
UI : react-markdown (rendu bulle) + styles prose — lecture seule, 0 action exécutée
Phase 2 (optionnel) : RAG FTS5 sur Documents/Notes (pas de vector DB nécessaire au volume HPP)
Phase 3 (optionnel) : tools lecture seule (ex. « détail facture FAC-… ») puis actions avec confirmation
```

### Coût estimé
| Poste | Mensuel |
|---|---|
| Groq (3-4 M tokens) | **< 1 $** |
| Marge burst (×10 volume) | < 10 $ |
| Total | **≪ 50 $/mois (plafond)** |

### Migration 0 downtime (5 étapes, sans rupture)
1. **Feature flag** : env `HPP_LLM_PROVIDER` (absent = comportement actuel) + kill switch `HPP_AI_ASSISTANT=off` câblé au runbook/ecosystem.
2. **Adaptateur + tests** : `hpp-llm-provider.ts` + réécriture des **tests perdus** : assertion 0-PII (le payload ne contient que la whitelist), fallback on-error/on-timeout, mock provider KO.
3. **Patch contexte** : devise + `role:'system'` + config modèle explicite (température basse ~0.3 pour factuel).
4. **Deploy rehearsal** : même chaîne que 8H (artefact scellé, smoke 20 → smoke assistant étendu : 200 ADMIN / 403 OPS / fallback si clé absente / latence mesurée dans l'audit).
5. **Rollback** : le fallback rule-based existant est le filet permanent ; retour arrière = retirer l'env var (aucune migration DB).

---

## 7. Plan d'action

### Volet A — CMS (finition, aucune urgence bloquante)
| # | Action | Effort | Risque si différé |
|---|---|---|---|
| A-1 | Batch perf post-GO (D-P7-3) : RSC progressif, lazy @tanstack/react-table, purge deps mortes (next-auth, next-intl, mdxeditor, dnd-kit, react-syntax-highlighter…), re-mesure 28 pages | 2-3 j | budget +8 % persiste, TTI mobile dégradé |
| A-2 | Error/Loading/NotFound par segment + **skip-link** + créer la route `/offline` précaquée par le SW | 1 j | UX cassée silencieusement hors-ligne |
| A-3 | Décision direction dark mode (ON = ThemeProvider + toggle / OFF = retirer tokens .dark) ; layout desktop ≥ md pour gestion | 1-2 j | expérience desktop médiocre |
| A-4 | Exposer les CustomFields (routes + UI) ou retirer les tables de la migration | 1 j | dette de schéma fantôme |
| A-5 | Sécurité mineure : rate limit + audit sur `/api/auth/refresh`, purge secrets de démo du repo, plan nonce CSP (P7) | 1 j | brute-force refresh, fuite repo |
| A-6 | **Re-synchroniser le repo sur l'artefact déployé** : restaurer src 8H (26 routes), schema Prisma 41 tables, specs e2e 21-26, tests assistant, décider Container/ContainerGroup (migration de restauration ou retrait code) | 1-2 j | **non-reproductibilité : tout futur dev en aveugle** |
| A-7 | Données légales direction : saisir NIF/RCCM réels + CGV + signature (B-7) — action direction, pas code | 0 j dev | conformité fiscale contestable |

### Volet B — Agent IA (remplacement provider)
| # | Action | Effort | Risque si différé |
|---|---|---|---|
| B-1 | Créer clés Groq + env VPS (`HPP_LLM_PROVIDER`, `HPP_GROQ_API_KEY`) | 0,5 j | — |
| B-2 | `hpp-llm-provider.ts` + patch contexte (devise, role system, température) + react-markdown UI | 1-2 j | prod dégradée permanente |
| B-3 | Réécrire tests perdus : 0-PII, fallback KO/timeout, e2e assistant (spec 24) | 1 j | garantie 0-PII non verrouillée |
| B-4 | Audit meta + durationMs/provider ; runbook kill switch ; smoke assistant étendu dans le deploy script | 0,5 j | latence prod non mesurable |
| B-5 | (Option) RAG FTS5 documents puis tools lecture seule | 3-5 j | agent reste purement descriptif |
| B-6 | (Option) Assistant portail clients (contexte self-scoped, ton client) | 2-3 j | — |

### Risques transverses
- **R1** : dépendance à un provider externe (Groq) depuis le VPS → mitigué : timeout 15 s + fallback rule-based permanent.
- **R2** : drift repo↔prod non résolu avant tout dev → **A-6 doit précéder B-2**.
- **R3** : montée en gamme sans garde-fou → chaque étape passe par rehearsal + smoke + rollback, comme 8H.

---

## 8. GO / NO-GO

- [ ] Audit validé direction (présent document)
- [ ] Décision garder/remplacer : **recommandation = hybride** (CMS gardé + provider IA remplacé selon D-P8-1)
- [ ] Budget provider IA validé (< 5 $/mois estimé, plafond 50 $)
- [ ] Priorisation volet A (A-6 recommandé en premier)
- [ ] GO implémentation (aucune ligne de code modifiée avant ce GO)

---

## Annexe A — Preuves chiffrées clés

| Métrique | Valeur | Source |
|---|---|---|
| Routes API prod | 182 (gestion 126 · portail 45 · auth 7 · autre 4) | comptage artefact 8H |
| Modèles de données | 31 déclarés / 41 tables runtime + FTS5 | schema Prisma + DB rehearsal |
| Modules services | 59 `hpp-*` (~10 149 lignes) | `src/lib` artefact |
| Tests | Vitest 398 statiques = **589 exécutés** · Playwright 36 présents = **61 baseline** (6 specs perdues) | PHASE_8H_NOTES |
| Isolation | matrice e2e 13 lignes + 4×10 unit — **0 fuite cross-client** | spec 06 + RBAC_MATRIX 14/14 |
| Audit log | 140 appels / 89 fichiers / 142 actions | comptage artefact |
| Lighthouse prod | A11y 100 ×24 pages ; Perf 94 dashboard, 94 login, 98-99 fiches ; variance 48-99 | LIGHTHOUSE_REPORT Run 2 |
| Bundle | 198,9-217 KB transfert/route ; total client 967 KB gzip ; 93 % `'use client'` | Phase 7.9 |
| Benchmark LLM | 10/10 · p50 790 ms · p95 1 197 ms · 0 hallucination · refus PII ✅ · devise hallucinée € | `/tmp/hpp-ai-benchmark-results.json` (audit 8I) |
| Immuabilité facture | 100 émissions sans trou · VOID 0001→0002 · PDF figé 0444 + sha256 | LEGAL_COMPLIANCE §1-3 |
| Smoke déploiement 8H | 20 points (15 ✅ / 5 mécaniques au deploy) · rollback auto | PHASE_8H_NOTES |

## Annexe B — Détail des réponses du benchmark LLM
Fichier : `/tmp/hpp-ai-benchmark-results.json` (copie d'audit, hors repo). Pattern reproduit fidèlement : prompt système en `role:'assistant'`, contexte JSON en 2ᵉ message `assistant`, `thinking: disabled`, timeout 15 s — identiques à `hpp-ai-assistant.ts:241-252`. Clients synthétiques (« Client Delta SARL », « Ets Lumumba Trading », « Client Kivu Metals ») — **0 PII réelle utilisée**.

## Annexe C — Conformité aux interdits du mandat
| Interdit | Statut |
|---|---|
| Aucune modification de code avant décisions direction | ✅ 0 fichier src/tests modifié (seul le présent doc est créé) |
| Aucun benchmark payant sans validation budget | ✅ 0 $ dépensé |
| Aucune PII dans les tests d'audit | ✅ noms synthétiques, 0 donnée réelle |
| Aucun changement de l'agent en prod sans plan de migration | ✅ prod intacte ; plan §6 |
| Ne pas casser le fallback rule-based | ✅ aucun changement ; le plan le conserve comme filet |
