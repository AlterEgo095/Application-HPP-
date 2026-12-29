# PHASE 8F AUDIT — Custom Fields CRM extensible
**Date** : 2026-12-25 · **Base** : prod `phase8E` (déployée 2026-12-25, tous gates verts) · **Statut** : AUDIT — aucun code avant validation direction

---

## 1. Baseline (avant Phase 8F)

| Gate | Valeur réelle certifiée | Note |
|---|---|---|
| Vitest | **492/492** (441 baseline + 51 8E) | 0 failed — comptage réel (848 historique = double-comptage retries) |
| Playwright | **47/47** (36 baseline + 11 8E) | 1 flaky repassé en retry — 0 failed |
| TSC / Lint | 0 / 0 | ✅ |
| npm audit prod | 0/0/0/0 | ✅ |
| Health prod | `{"commit":"phase8E","status":"ok","db":"up"}` | déployé 2026-12-25 |
| QR scellé | `2023294953ac0b09…16a3f6f3` | identique avant/après 8E |
| Cron daily | `{"ok":true,…,"textVersions":0}` | INC-12 préservé |
| Scale réelle | **0 client en prod**, 124 en dev | le « 10k+ » est une cible de conception, pas une charge actuelle |
| SQLite VPS | **3.45.1 — ENABLE_FTS5 confirmé** (probe `CREATE VIRTUAL TABLE … fts5` OK sur copie) | prérequis D-P8F-1 validé |

**Important discipline DB** : le prod ne reçoit JAMAIS `prisma db push` — uniquement migrations SQL versionnées (pattern 8A/8C/8E prouvé). `db push` ne touche pas les tables inconnues sans `--accept-data-loss`, mais la règle reste : **toute évolution schema 8F = SQL idempotent versionné**.

---

## 2. Cartographie existante

### 2.1 Modèle Client (`prisma/schema.prisma:58`)
- 20 champs : identité (name, email unique, phone, company), adresse (address, city, country), fiscalité (nif, rccm, cgvAcceptedAt — D7), workflow (status PENDING/ACTIVE/REJECTED, source, archivedAt/By), relation (assignedToUserId), notes
- Index : `status`, `assignedToUserId` (+ unique email)
- **Aucune colonne extensible** : tout ajout métier exigeait un dev — c'est la douleur 8F

### 2.2 Liste clients (`src/lib/hpp-client-filters.ts`)
- `parseClientListParams` : page/limit (offset, limit 5–50 clamp), search, status, assignedTo (me/none/userId), tags[], overdueOnly, dateRange (7d/30d/90d), sort (activity|name|createdAt|status|overdue)
- `buildClientWhere` : recherche = `contains` sur name/email/phone/company + tags (LIKE SQLite — case-insensitive ASCII uniquement ; accents non normalisés)
- `listClients` : **offset pagination** (`skip: (page-1)*limit, take: limit+1` → hasMore) + `total` (COUNT) ; sort `activity` est **calculé** (map MAX sur 5 sources via `lastActivityMap`) — non cursurable en l'état
- `overdueCountsMap` : groupBy FollowUp
- UI : `/gestion/clients` + `filter-sheet` + `client-row`

### 2.3 Fiche client 360° (`src/app/gestion/clients/[id]/page.tsx`, 600 lignes)
- 10 onglets fixes (timeline, notes, suivi, demandes, devis, commandes, expéditions, documents, paiements, réclamations) via `TabBar`
- Header `data-hpp-client-fiche` (zone d'accueil pour la section « Champs personnalisés »)

### 2.4 Export CSV (`src/lib/hpp-clients-export.ts` + `hpp-csv.ts`)
- Colonnes fixes (id, nom, email, phone, status, assignedTo, tags, createdAt, lastActivityAt, tasksOverdue) · cap 1000 lignes
- **Anti-injection formules présent** (`csvCell` préfixe `'` pour `= + - @ \t`) ✅

### 2.5 Pipeline fichiers 8A (`src/app/api/gestion/documents/route.ts` + `hpp-storage.ts`)
- Upload multipart : magic bytes + UUID + audit `DOC_UPLOAD` + `writeFrozenPdf`/`resolveStoredPath` (chemins scellés)
- Réutilisable tel quel pour le type FILE (D-P8F-4)

### 2.6 RBAC
- Staff : `withGestion(roles?)` · Portail : `withClientScope()` (jamais sans scope)
- Convention : ADMIN = write config ; ADMIN+COMMERCIAL = lecture/écriture métier ; OPERATIONS = périmètre colis

### 2.7 Cron/purge (`hpp-purge.ts`)
- Pattern TTL éprouvé (textVersions 8E) — extensible pour purge valeurs orphelines 8F

---

## 3. Analyse d'impact par sous-phase

### 8F-1 — Modèles + service (~8h)
- **CustomFieldDefinition** : entityType (CLIENT/QUOTE/SHIPMENT/ORDER), key slug, label, description, fieldType (8), enumValues (JSON), validationRegex, required, defaultValue (JSON), visibleInList, filterable, order, isActive, createdBy + `@@unique([entityType, key])` + `@@index([entityType, isActive])`
- **CustomFieldValue** : fieldId, entityType, entityId, value (String JSON), updatedBy + `@@unique([fieldId, entityId])` + `@@index([entityType, entityId])`
- Service `src/lib/hpp-custom-fields.ts` : CRUD définitions (validation zod par type — slug `^[a-z0-9_]{2,40}$`, enumValues 1–20 options, **max 20 définitions actives par entityType**), upsert valeurs (coercition par type : STRING≤500, TEXT≤4000, NUMBER numeric, DATE ISO, BOOLEAN, ENUM ∈ options, MULTI_ENUM ⊆ options, FILE → documentId existant), resolution bulk (1 query IN pour hydrater listes)
- Migration SQL additive idempotente (2 tables + index) — zéro ALTER

### 8F-2 — API + UI gestion des champs (~8h)
- `POST/GET/PATCH/DELETE /api/gestion/custom-fields` — **ADMIN only** (DELETE = soft : isActive=false, valeurs conservées)
- `PUT /api/gestion/custom-fields/values/:entityType/:entityId` — ADMIN+COMMERCIAL (batch upsert + audit `CUSTOM_FIELD_VALUES_UPDATED`)
- UI `/gestion/more/custom-fields` (liste + création + édition, pattern text-templates 8E : onglets par entityType, CTA `bottom-20` — leçon INC-8E-2)
- Composant `<CustomFieldsSection entityType entityId editable />` (rendering par type + validation client)

### 8F-3 — FTS5 + pagination cursor (~6h)
- **FTS5** : table virtuelle `ClientFts` (external content `content='Client'`, colonnes indexées : name, email, phone, company) + **3 triggers** (AFTER INSERT/UPDATE/DELETE sur Client) — DDL additif pur, aucune colonne modifiée
- Recherche : `MATCH` avec **échappement obligatoire** (phrase quotée `"…"`, opérateurs FTS neutralisés) → clientIds → injectés dans `buildClientWhere` (`id IN`) → tous les filtres existants continuent de fonctionner ; **fallback LIKE automatique si MATCH vide** (progressive enhancement)
- Rebuild : `INSERT INTO ClientFts(ClientFts) VALUES('rebuild')` — script + endpoint ADMIN
- **Pagination cursor** : ajout colonne additive `Client.lastActivityAt` (backfill SQL depuis les 5 sources d'activité, maintenue app-side aux écritures) → keyset `(lastActivityAt|createdAt|name, id)` + curseur opaque base64 ; **compat** : `page` offset accepté jusqu'à fin 8F (UI/tests non-cassés), puis bascule UI

### 8F-4 — Câblage fiche client + filtres + export (~4h)
- Fiche : section « Champs personnalisés » (visibleInList en lecture, édition inline si droits)
- Liste : filtres dynamiques (fields filterable) dans `filter-sheet` + colonnes additionnelles (visibleInList) dans `client-row`
- Export : colonnes `cf_<key>` ajoutées à CSV_HEADER dynamiquement (csvCell protège déjà)

---

## 4. Points de vigilance transverses

1. **Prisma × FTS5** : Prisma ne connaît pas la table virtuelle — interdiction `db push` prod (règle §1) ; en dev, `db push` exige vigilance (il pourrait vouloir dropper la table inconnue avec `--accept-data-loss` — jamais utilisé en prod de toute façon)
2. **FTS5 injection** : toute entrée utilisateur → phrase quotée + neutralisation `* " ( ) NEAR NOT AND OR` ; jamais de concaténation brute
3. **Accents/normalisation** : tokenizer unicode61 gère le français correctement ; fallback LIKE si besoin
4. **Valeurs NULL par défaut** : clients existants sans valeurs → UI affiche vide, export colonne vide, aucun NPE (interdit direction)
5. **PII** : custom fields staff-only — **aucune exposition portail** (pas de route `/api/portail/*` 8F) ; audit log sans valeurs sensibles (metadata : fieldKey, entityType, entityId — jamais la valeur)
6. **Cron** : purge orphelines (valeurs sans définition/entité) — extension non-bloquante de `purgeOldTextVersions` pattern (INC-12 préservé)
7. **Bundle** : aucun nouveau composant lourd — < 5 KB delta gzip
8. **Rollback** : migrations additives → rollback code = compatible (tables ignorées) ; FTS5 triggers droppés si besoin (`DROP TRIGGER`) sans toucher Client

---

## 5. Risques identifiés

| ID | Risque | Gravité | Prob. | Mitigation |
|---|---|---|---|---|
| R-8F-1 | Trigger FTS5 ralentit les écritures Client | Moy | Faible | Bench avant/après ; triggers locaux ; rollback = DROP TRIGGER |
| R-8F-2 | Drift schema : FTS5/virtual non-tracké par Prisma | Haut | Moyen | Migrations SQL versionnées uniquement ; test idempotence ×2 |
| R-8F-3 | Coercition faible → valeur corrompue (JSON) | Moy | Faible | Zod strict par type + tests table par table + re-validation lecture |
| R-8F-4 | Curseur sur sort « activity » sans colonne persistée | Haut | Certain (si non traité) | Colonne `lastActivityAt` additive + backfill (§3 8F-3) |
| R-8F-5 | Export CSV largeur explosive (>20 champs) | Faible | Moyen | Cap 20 définitions actives/entityType |
| R-8F-6 | FTS5 MATCH syntaxe invalide → 500 recherche | Moy | Moyen | Échappement systématique + try/catch → fallback LIKE |
| R-8F-7 | Régression listes existantes (48/56… tests baseline) | Haut | Faible | Dual-mode cursor/offset ; 0 changement d'API rompant ; baseline re-certifiée |

---

## 6. Décisions D-P8F-1..5 (recommandations argumentées)

| ID | Question | Recommandation | Justification |
|---|---|---|---|
| **D-P8F-1** | Recherche full-text | **A — SQLite FTS5 natif** | Support VPS confirmé (§1) ; external content + triggers = zéro double-write applicatif ; fallback LIKE intégré ; B (LIKE index) reste le fallback de secours déjà en place |
| **D-P8F-2** | Pagination | **A — cursor-based (keyset)** | Colonne `lastActivityAt` rend l'activité cursurable ; dual-mode = zéro régression ; offset conservé en compat transitoire |
| **D-P8F-3** | Types de champs | **A — 8 types** | Couverture métier complète (freight : numero conteneur STRING, notes TEXT, tonnage NUMBER, date chargement DATE, assayé BOOLEAN, incoterm ENUM, ports MULTI_ENUM, BL FILE) ; coût marginal faible via coercition zod centralisée |
| **D-P8F-4** | Type FILE | **A — pipeline 8A existant** | documents route éprouvée (magic bytes + UUID + audit) ; FILE = référence documentId → zéro nouveau stockage |
| **D-P8F-5** | Entités couvertes | **A — CLIENT + QUOTE + SHIPMENT + ORDER** au modèle ; **UI câblée CLIENT en 8F-4**, autres entités câblées en phase suivante | Le modèle générique coûte identique à CLIENT-only ; le câblage UI increment évite le big-bang |

---

## 7. Plan de rollback par sous-phase

| Sous-phase | Rollback |
|---|---|
| 8F-1 | DROP TABLE CustomFieldValue/Definition (additif — code 8E compatible sans) |
| 8F-2 | Routes/UI : revert commit — tables ignorées |
| 8F-3 | `DROP TRIGGER client_fts_*; DROP TABLE ClientFts;` + revert curseur (mode offset re-devient défaut) ; `lastActivityAt` conservée (inertes) |
| 8F-4 | Revert UI/CSV (colonnes `cf_*` absentes si tables vides) |

---

## 8. GO / NO-GO Phase 8F

**GO recommandé** — conditions :
1. Validation direction des décisions D-P8F-1..5 (recommandation : A/A/A/A/A)
2. Aucun code avant validation de `docs/PHASE_8F_PLAN.md` (livré en parallèle, 1 page)
3. Baseline 8E re-certifiée à chaque gate (492 Vitest / 47 Playwright / TSC 0 / Lint 0 / audit 0/0/0/0)
4. QR scellé + cron daily vérifiés avant/après déploiement
