# PHASE 8E AUDIT — Rich Text Editor + Corrections + Variables

> Date : 2026-12-24 · Périmètre : audit préalable obligatoire (prompt 8E §2) — **aucune ligne de code produite**.
> Source de vérification : workspace local (`/home/z/my-project`), VPS prod `95.111.226.63` (lecture seule), docs 8A/8C.

---

## 1. Baseline (avant 8E) — mesures réelles

### 1.1 Checks techniques (prompt §1.1)

| Check | Attendu | Mesuré (workspace local) | Mesuré (prod hpph.net) | Verdict |
|---|---|---|---|---|
| Vitest | 797/797 | **441/441** (30 fichiers, `tests-unit/`) | — | ❌ local ≠ baseline |
| Playwright | 45/45 | **ÉCHEC global-setup** : `login global COMMERCIAL → 500` (+ binaires chromium réinstallés, `ms-playwright` absent du sandbox) | — | ❌ non reproductible local |
| `tsc --noEmit` | 0 erreur | 0 | — | ✅ |
| `eslint .` | 0/0 | 0/0 | — | ✅ |
| `npm audit --production` | 0 critical / 0 high / 0 moderate | **26 vulns : 2 critical, 15 high, 8 moderate, 1 low** | — | ❌ local |
| `/api/health` prod | `commit: phase8C` | — | `{"status":"ok","db":"up","commit":"phase8C","diskFreeGB":30.5}` | ✅ |
| `https://qr.hpph.net/` | 200 | — | 200 | ✅ |
| QR scellé sha256 | `20232949…16a3f6f3` | — | **`2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3`** (match intégral) | ✅ |
| pm2 hpp-qr | 0 restart | — | `hpp-qr restarts: 0` (uptime 5.1 h ; hpp-app 2.9 h) — origine commune ≈ événement daemon/VPS antérieur au déploiement 8C, jamais relancé par nous | ✅ |

### 1.2 ⛔ Constat majeur n°1 — DÉRIVE DU WORKSPACE LOCAL (snapshot pré-8C)

Le workspace local **n'est PAS l'état prod phase8C**. Preuves factuelles :

| Élément | Prod (VPS `/opt/HPP-APP/.next/standalone/`) | Local (`/home/z/my-project`) |
|---|---|---|
| `src/lib/hpp-mass-message.ts` + tests | ✅ présent (31 tests) | ❌ **absent** |
| `src/lib/hpp-welcome-back.ts` | ✅ présent | ❌ absent |
| API `messages-bulk/`, `recipient-lists/` | ✅ présentes | ❌ absentes |
| Fichiers src `.ts/.tsx` | 429 | ~340 |
| Tests `tests-unit/*.test.ts` | 55 fichiers (797 tests) | 30 fichiers (**441 tests**) |
| `next` | **16.5.3** | **16.1.3** (≤16.4.4 ⇒ **critical** npm audit) |
| `next-auth` | **absent** (R-1) | **4.24.13 présent** (⇒ **critical** npm audit) |
| `overrides` package.json | 11 (`defu, deepmerge-ts, effect, eslint-plugin-react-hooks, js-cookie, lodash, lodash-es, picomatch, prismjs, source-map-js, jsdom@27.4.0`) | **0** |
| `zod` | — | 4.3.5 (< 4.6.6 ⇒ **high** GHSA-mrhx-c7xc-m3w5) |
| `jsdom` résolu | 27.4.0 (override INC-12) | **31.3.0** (via isomorphic-dompurify + vitest) |

**Analyse** : le fix R-1 (alignement deps) et l'override INC-12 (`jsdom: 27.4.0`) ont été appliqués **au niveau du kit de déploiement/VPS**, mais le workspace local est resté (ou a été restauré) au snapshot pré-8C. `npm audit` local reflète l'arbre pré-R-1. Les 26 vulnérabilités locales sont donc une **dérive**, pas une régression prod : prod tourne en `phase8C` avec l'arbre R-1 corrigé (0 crit/high/mod validé au déploiement 8C).

**Conséquence** : les 441 tests locaux verts ne prouvent PAS la baseline 797 ; les E2E locaux échouent (login 500 — environnement/DB divergents). Toute écriture de code 8E sur ce workspace créerait des conflits de merge avec la source de vérité prod.

**Recovery path — nouveau gate préalable R-8E-0 « Re-synchronisation workspace »** (aucun code 8E avant) :

1. Backup workspace local complet (tar horodaté).
2. Tar VPS de `/opt/HPP-APP/.next/standalone/` (exclure `node_modules`, `.next/static`, `db/`, `uploads/`) → `sftp_put.py` → restore de `src/`, `tests-unit/`, `tests-e2e/`, `package.json`, `prisma/`, configs.
3. `bun install` → `prisma generate` → vérifier overrides (11) + `next 16.5.3` + absence `next-auth`.
4. Rejouer les gates complets : **797/797 Vitest, 45/45 Playwright, TSC 0, Lint 0, npm audit 0 crit/0 high/0 mod**.
5. Diff de contrôle vs snapshot pré-8C : zéro perte 8A/8C.

### 1.3 ⚠️ Constat majeur n°2 — ASSETS 8A (§1.2) : 6/6 absents en prod

Vérifié en lecture seule sur la DB prod (`/opt/HPP-APP/db/custom.db`, `mode=ro`) :

| Asset | Attendu | Mesuré prod |
|---|---|---|
| Signature directrice (`DocumentSignature`) | uploadée | **table vide** |
| Logos blanc + monochrome (`uploads/logos/`) | uploadés | **répertoire vide** |
| Template « Facture officielle » ACTIVE v1 (`DocumentTemplate`) | actif | **table vide** |
| Facture test avec signature | PDF contient bloc signature | **aucune Invoice ISSUED** |
| Settings B-7 (`CompanyConfig`) | NIF/RCCM/CGV/paiements | CGV ✅ (248 chars, version 3) · **NIF, RCCM, mpesa/orange/airtel/bank = vides** |
| NIF/RCCM visibles facture | plus de « À confirmer » | ❌ bandeau « DOCUMENT A COMPLETER » toujours actif (valeurs vides) |

→ Documentés dans `docs/BLOCKERS.md`. Non bloquant pour 8E (l'éditeur ne dépend pas de la signature — prompt §1.2) ; bloquant pour tout smoke 8A/8E impliquant un PDF signé. **Action direction requise** : uploader les assets via l'UI `/gestion/more/*` (jamais en SQL direct).

### 1.4 Autres mesures

- **AuditLog** : **105 actions distinctes** dans le src 8C prod (`grep -rhoE "action: '[A-Z_]+'" | sort -u | wc -l` = 105 ; le chiffre « 102 » du prompt est approximatif). Aucune collision avec `TEXT_TEMPLATE_*` / `AI_CORRECTION_*` ; les actions sont des strings libres (pas d'enum DB). Existant proche : `TEMPLATE_CREATED / TEMPLATE_ARCHIVED / TEMPLATE_DUPLICATED` (8A, DocumentTemplate) — préfixes 8E distincts.
- **IA** : aucun module LLM dans `src/` ; `GROQ_API_KEY` **absente** du `.env` ; `z-ai-web-dev-sdk@0.0.18` présent dans `package.json` mais **jamais importé** (usage backend uniquement).
- **Bundle** (méthode 8C : HTML first-load gzip, build prod `HPP_DIST_DIR=.next-prod-local`) : `/gestion/messages-bulk/new` = **250.3 KB** = pile à la limite du budget 250 KB (D-P8C-11). Marge réelle ≈ 0 sur cette page ⇒ TipTap **obligatoirement** en dynamic import (chunk séparé, hors first-load des pages critiques).

---

## 2. Cartographie ciblée (§2.1 du prompt)

| Sujet | État exact (fichier:ligne) |
|---|---|
| `Quote.notesPublic` | `prisma/schema.prisma:152` — `String?` texte brut. Zod `max(2000)` (hpp-quote-service.ts:48). Édition : textarea simple `quotes/new/page.tsx:260` + PATCH `api/gestion/quotes/[id]`. Rendu PDF : `hpp-pdf.tsx:441-444` — `<Text>{d.notesPublic}</Text>` **texte brut échappé par react-pdf** (aucun HTML, aucune variable). Rendu portail : `portail/quotes/[id]/page.tsx:155-158` — texte brut échappé par React. Détail staff : affichage lecture seule. |
| `Invoice.notesPublic` | `schema.prisma:259` — idem. Modification **DRAFT uniquement** (`assertInvoiceMutable`, hpp-invoice-service.ts:140, interdits 25/37). Rendu PDF `hpp-pdf.tsx:327-330`. |
| `Order.notesPublic` | **existe aussi** (`schema.prisma:207`, `orders/new`, `orders/[id]`, portail `orders/[id]`) — hors périmètre prompt : **décision à trancher** (étendre 8E aux Orders ou non). |
| `DocumentTemplate.layout` | JSON structuré `TemplateLayout` (hpp-document-templates.ts:35-59) : showLogo/accentColor/showNifBanner/showLegalFooter/showPaymentMethods/showCgv/signature{label,heightPt}. Les notes ne transitent PAS par le layout — rendues dans le corps PDF. Extension additive possible sans conflit. |
| `ClientNote` | Phase 2 CRM (`schema.prisma:512`) : notes internes client (NOTE/CALL/EMAIL/MEETING/OTHER, pinned, soft-delete archivedAt), contenu texte brut, **aucune sanitization** aujourd'hui. Rôle différent du versioning 8E ⇒ ne pas réutiliser comme stockage ; en revanche `TextVersion.entityType` pourra viser `CLIENT_NOTE` pour l'historique. |
| DOMPurify | `isomorphic-dompurify@4.10.0`, utilisé UNIQUEMENT dans `hpp-document-templates.ts`. `sanitizeTemplateHtml()` (l.180-189) : whitelist `p,br,b,strong,i,em,u,span,div,ul,ol,li,h1-h4,small,sub,sup,hr,a` + attribut `href` seul, data/aria attrs interdits, cap 4000 chars, pas d'img/iframe/script/style. **Compatible 1:1 avec la sortie TipTap visée (H2/H3, lists, b/i/u, links).** |
| Templates PDF | `@react-pdf/renderer` (`hpp-pdf.tsx`). En-têtes/pieds template 8A : `htmlToPdfLines(sanitizedHtml, vars)` (hpp-document-templates.ts:215) — HTML sanitizé → segments stylés (bold/italic/underline), caps : 12 lignes / 220 chars / 4000 chars HTML. Variables : substitution regex `\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}` en **texte brut** (l.240-243), inconnu → `''`. |
| Variables | **Un système serveur EXISTE** (8A) : `buildTemplateVariables()` (hpp-document-templates.ts:293-323) — whitelist map explicite : `date.today`, `company.{name,nif,rccm,address,phone,email,website}`, `client.{name,email,address,nif,rccm,phone}`, `invoice.{reference,total,totalFormatted}`, `quote.{reference,total,totalFormatted}`, `document.{reference,totalFormatted}`. Résolution **serveur uniquement**, inconnu → vide. **Manquants pour la liste 8E** : `order.reference`, `shipment.reference`, `date.due`. À réutiliser/étendre — ne pas créer un 2e système. |
| `hpp-ai-assistant.ts` | **N'existe pas** — à créer. Aucune collision. |
| Groq | Aucune intégration existante, `GROQ_API_KEY` absente. Alternative in-house disponible : `z-ai-web-dev-sdk` (déjà installé, backend only). → voir Décisions §5. |
| AuditLog | 105 actions (prod 8C). `writeAuditLog` (hpp-audit.ts) : actor/actorRole/action/entity/entityId/meta JSON/ip. Meta IA sans contenu : pattern déjà utilisé (`MASS_MESSAGE_SENT` 8C logge counts sans contenu). |
| UI éditeur | **Aucun éditeur riche dans `src/`** — pages templates = `Textarea` + placeholders HTML (`gestion/more/templates/page.tsx:452-459,596-601`). `@mdxeditor/editor@4.6.5` présent dans package.json mais **0 import** (dépendance morte qui tire `js-yaml` vulnérable). shadcn complet dispo : `drawer.tsx` (vaul)=BottomSheet, `sheet.tsx`, `sonner.tsx`=Toast, `skeleton`, `tabs`, `accordion`, `select`, `popover`, `dropdown-menu`, `textarea`. Composants HPP : `src/components/hpp/*` (status pills, dialogs). Pas de `EmptyState`/`AppHeader` en fichiers dédiés — patterns inline récurrents. TipTap **non installé**. |
| Rate limit | `hpp-rate-limit.ts` (RateLimiterMemory, buckets : export CSV 1/min, portail 60/min…) — pattern 8C 5/min/user réutilisable ; 8E ajoutera bucket `ai-correction` 10/min/user. |
| Purge cron | `hpp-purge.ts` existe (cron daily `/api/cron/daily`, INC-12 corrigé par override jsdom 27.4.0). Extension TTL 10 versions = point d'entrée naturel. |
| Bundle | Voir §1.4 — wizard déjà à 250.3 KB ⇒ zéro marge sans lazy-load strict. |

---

## 3. Analyse d'impact (§2.2 du prompt) — enrichie audit

| Fichier / zone | Impact 8E | Mitigation |
|---|---|---|
| Workspace local vs prod | **DÉRIVE PRÉ-8C** — coder ici = divergence garantie | **Gate R-8E-0** : re-sync depuis VPS + gates complets avant tout |
| `Quote.notesPublic` / `Invoice.notesPublic` | Passage texte brut → HTML sanitizé (le champ reste TEXT — additif) | Sanitization DOMPurify serveur à la sauvegarde (réutiliser `sanitizeTemplateHtml`) ; rétrocompat : ancien texte brut = HTML dégénéré valide |
| `hpp-pdf.tsx` rendu notes | `<Text>` brut → rendu lignes stylées + variables | Nouveau renderer notes (variante `htmlToPdfLines` avec caps notes dédiés) ; **fallback strict** : HTML sans variables/insanisable → texte brut. PDFs déjà émis : pdfPath figé, JAMAIS régénérés (interdit 5) — zéro impact |
| **Portail client** (`portail/quotes|invoices|orders/[id]`) | notesPublic HTML serait affiché comme texte brut (tags visibles) | Le contenu stocké est déjà sanitizé serveur ; rendu portail via le même HTML sanitizé (ou double sanitization au niveau API portail — defense in depth). Jamais de HTML client non sanitizé |
| `buildTemplateVariables` | Étendre : `order.reference`, `shipment.reference`, `date.due` | Additif, whitelist seule source de vérité ; inconnu → `''` + log `VARIABLE_UNKNOWN` (meta : key + entityType + entityId, **sans valeur** — la valeur peut contenir de la PII) |
| `hpp-ai-assistant.ts` | Nouveau (n'existe pas) | Interface pluggable provider (LLM in-house ou Groq) + fallback rule-based ; timeout 10 s ; jamais bloquant |
| zod `max(2000)` notesPublic | HTML gonfle la taille (markup) | Décision cap : conserver 2000 ou aligner 4000 (cap sanitizeTemplateHtml) — **à trancher** |
| `package.json` / bundle | TipTap ~15-20 KB gzip + suppression possible `@mdxeditor/editor` (0 usage, tire js-yaml vulnérable) | Dynamic import strict (dynamic import) des 3 pages éditeur ; suppression @mdxeditor proposée pendant R-8E-0 ; mesure par page ≤ 250 KB |
| Cron `/api/cron/daily` | Extension purge TextVersion (TTL 10) | Leçon INC-12 : TOUTE nouvelle dep doit être Node 20-safe (TipTap = client-only ✅ ; Groq via `fetch` natif, pas de SDK Node ✅) ; smoke cron après déploiement |
| PDFs déjà émis | Aucun | Immuabilité D-P3-4 inchangée — `resolveVariables` ne touche que les rendus futurs |

---

## 4. Risques identifiés (§2.3 du prompt) — enrichis

| # | Risque | Probabilité | Impact | Mitigation |
|---|---|---|---|---|
| R-0 | **Coder sur un workspace dérivé (pré-8C)** — conflits/pertes vs prod | Réalisée (constatée) | Critique | **R-8E-0 re-sync + gates 797/45/audit avant toute ligne** |
| R-1 | XSS via HTML non sanitizé (notes, templates) | Moyen | Critique | DOMPurify serveur obligatoire à la sauvegarde (whitelist existante) + tests Vitest (`<script>`, `<img onerror>`, `<iframe>`, `onclick`, `javascript:`) + E2E |
| R-2 | Variables résolues côté client | Moyen | Critique | Résolution serveur uniquement (génération PDF / preview endpoint) ; le client ne reçoit jamais de valeurs substituées à partir d'entrée libre |
| R-3 | PII envoyée au LLM | Moyen | Critique | Payload = texte à corriger uniquement (l'admin le voit avant clic) ; audit `AI_CORRECTION_REQUEST {textLength, fallbackUsed}` sans contenu ; **ne jamais** pré-résoudre les variables avant envoi LLM |
| R-4 | Groq quota/clé absente | **Certaine à ce jour** (clé absente) | Faible | Fallback rule-based automatique ; ou provider in-house (voir D-P8E-2) |
| R-5 | Bundle > 250 KB | Moyen | Moyen | TipTap en dynamic import ; pages éditeur mesurées individuellement ; wizard déjà à 250.3 KB ⇒ toute régression bundle = STOP |
| R-6 | Récidive INC-12 (jsdom/undici Node 20) | Faible | Critique | Override `jsdom: 27.4.0` restauré par la re-sync ; smoke cron post-déploiement ; aucune dep Node-runtime ajoutée sans vérif Node 20 |
| R-7 | Régression PDF fallback (factures Phase 3) | Moyen | Élevé | E2E : facture sans template 8A = rendu historique inchangé à l'octet près (comparaison pdfHash sur fixture) |
| R-8 | Historique illimité (croissance DB) | Faible | Moyen | TTL 10 versions/entité (D-P8E-4=A), purge dans cron daily, index `(entityType, entityId)` |
| R-9 | Templates texte mal nommés / catégories libres | Faible | Faible | 5 catégories fixes + zod enum strict (D-P8E-3=A) |
| R-10 | Variable inconnue affichée au client | Moyen | Faible | Inconnu → `''` + log `VARIABLE_UNKNOWN` (sans valeur) |
| R-11 | Portail affiche tags HTML bruts si rendu non adapté | Certain sans adaptation | Faible | Rendu portail aligné (HTML sanitizé) — inclus dans 8E-4 câblage + test E2E portail |
| R-12 | `isDefault` multiples par catégorie | Moyen | Faible | Contrainte applicative en transaction (1 default/category) — SQLite sans index partiel |
| R-13 | Éditeur mobile (clavier masque toolbar) | Moyen | Faible | Tests devices 390×844 + 360×800 ; toolbar sticky ; focus management TipTap |

---

## 5. Recommandations

### 5.1 Ordre d'implémentation

```
R-8E-0  Re-synchronisation workspace (VPS → local) + gates complets   [BLOQUANT]
   ↓
8E-1  RichTextEditor TipTap + resolveVariables (extension buildTemplateVariables)
      + modèles TextTemplate/TextVersion (migration additive)          (8h)
   ↓
8E-2  Templates texte (5 catégories) + historique versions TTL 10      (6h)
   ↓
8E-3  hpp-ai-assistant.ts + 2 endpoints IA + bouton "Corriger"         (4h)
   ↓
8E-4  Câblage (gestion + portail) + Lighthouse + devices               (4h)
```

Chaque sous-phase : plan → backup DB → code → Vitest ≥85 % coverage services → Playwright → gates → rapport §12.

### 5.2 Points à clarifier avec direction (au-delà de D-P8E-1..4)

1. **D-P8E-2 (IA)** — `GROQ_API_KEY` absente ; Groq = SaaS externe (gratuit jusqu'à quota). Deux options conformes :
   - **(A-1) LLM in-house `z-ai-web-dev-sdk`** (déjà installé, backend-only, 0 clé, 0 SaaS supplémentaire) + fallback rule-based — **recommandé** ;
   - (A-2) Groq si la direction fournit une clé (interface pluggable identique — bascule par env).
   → Recommandation : implémenter `hpp-ai-assistant.ts` avec provider par env (`AI_PROVIDER=internal|groq|rule-based`), défaut = internal.
2. **Périmètre Orders** — `Order.notesPublic` existe ; inclure dans 8E (éditeur + historique) ou reporter ? Recommandation : inclure (même code path, +0.5h).
3. **Cap notesPublic** — 2000 (actuel) vs 4000 (aligné sanitizeTemplateHtml). Recommandation : 4000.
4. **Suppression `@mdxeditor/editor`** (0 import, tire `js-yaml` vulnérable) pendant R-8E-0. Recommandation : oui (audit propre + réduction surface).
5. **Portail** — rendu du HTML sanitizé validé (vs strip texte). Recommandation : HTML sanitizé (même whitelist), double sanitization à la couche API portail.
6. **Assets 8A §1.2 (6 items absents)** — upload requis par l'UI avant tout smoke impliquant signature/PDF final. Non bloquant pour 8E-1..3.

---

## 6. GO / NO-GO 8E

- [ ] **Conditions §1 remplies** — ❌ **NON** : workspace local dérivé (pré-8C, 441/797 tests, audit 26 vulns) → gate **R-8E-0** requis. Prod saine (phase8C, QR scellé intégral, hpp-qr 0 restart).
- [ ] **Décisions D-P8E-1..4 tranchées** — ⏳ en attente direction (D-P8E-2 avec point §5.2-1 à préciser).
- [x] Assets §1.2 vérifiés objectivement — ❌ 6/6 absents → BLOCKERS.md (non bloquant 8E-1..3, bloquant smokes signés).
- [ ] **Audit validé direction** — ⏳ ce document.

**Verdict : NO-GO au code 8E** tant que (1) R-8E-0 re-sync n'a pas rejoué les gates à 797/797 + 45/45 + audit 0/0/0, (2) D-P8E-1..4 (et points §5.2) ne sont pas tranchés, (3) cet audit n'est pas validé.
