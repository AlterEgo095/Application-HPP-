# PHASE 8F NOTES — Custom fields CRM + FTS5 + cursor pagination
**Statut** : ✅ DÉPLOYÉE PRODUCTION — commit `phase8F` (2026-12-25 06:54 UTC)
**Prérequis** : PHASE_8F_AUDIT.md · PHASE_8F_PLAN.md · décisions D-P8F-1..13 (DECISIONS_LOG)

## 1. Périmètre livré (8F-1 → 8F-4)

### 8F-1 — Modèles + service
- `prisma/schema.prisma` : `CustomFieldDefinition` (8 types, key slug unique par
  entityType, soft-delete isActive+archivedAt, cap 20 actifs) + `CustomFieldValue`
  (value JSON sérialisé, unique fieldId+entityId) + `Client.lastActivityAt` nullable.
- `src/lib/hpp-custom-fields.ts` : CRUD définitions (ADMIN), validation par type +
  coercition centralisée (lecture = écriture), valeurs par entité (upsert atomique),
  filtres custom (matchCustomFilter + resolveCustomFilterEntityIds), export CSV
  (formatCustomValueForCsv). Erreurs typées (REQUIRED_MISSING, ENUM_INVALID, …).

### 8F-2 — API + UI
- 7 endpoints : `/api/gestion/custom-fields` (GET staff / POST ADMIN),
  `[id]` (GET staff / PATCH ADMIN / DELETE=archive ADMIN / POST=restore ADMIN),
  `/api/gestion/custom-field-values/[entityType]/[entityId]` (GET staff /
  PATCH ADMIN+COMMERCIAL) + `/api/gestion/session` (D-P8F-8).
- UI `/gestion/more/custom-fields` : liste groupée 4 entités, éditeur BottomSheet
  (8 types, enumValues, regex, toggles, preview), drag & drop @dnd-kit (PATCH order),
  archive/réactivation. Carte « Champs perso. » dans /gestion/more.
- `<CustomFieldsSection />` sur la fiche client : édition inline, sauvegarde
  debouncée 500ms, erreurs inline, read-only OPERATIONS, empty state ADMIN.

### 8F-3 — FTS5 + cursor
- Migration `deploy-vps/phase8F-migration.sql` (idempotent ×2) : tables custom
  fields + `clients_fts` (FTS5) + 13 triggers (sync FTS insert/update/delete,
  lastActivityAt ins/upd, touch sur ClientNote/FollowUp/Quote/Shipment) + backfill
  (lastActivityAt=updatedAt, FTS depuis Client). Triggers écrivent INTEGER ms (D-P8F-9).
- `src/lib/hpp-fts.ts` : sanitizeFtsQuery (phrase quotée par terme — injection
  impossible) · searchClientsFTS (rank BM25, accents unicode61, **fallback LIKE**
  tracé `source:'fts5'|'like'`) · ftsAvailable.
- Endpoint `GET /api/gestion/clients/search?q=` (tout staff, 401 anon).
- Cursor keyset dual-mode (D-P8F-2) : `listClients` — `cursor=start|token` →
  keyset (lastActivityAt DESC, id DESC) + `nextCursor` ; `?page=N` inchangé
  (octet-preserved, 0 régression). Cursor invalide → fallback page mode.

### 8F-4 — Filtres + export
- `FilterSheet` : section « Filtres personnalisés » (defs filterable=true),
  inputs par type (ENUM/MULTI chips, NUMBER min/max, DATE from/to, BOOLEAN 3-état).
- API liste : `?customFilters={"fieldId":value}` (JSON, résolution service —
  intersection AND ; fieldId inconnu → 400 FIELD_UNKNOWN).
- Export CSV : colonnes `custom_<key>` (visibleInList=true) formatées par type
  (BOOLEAN oui/non, MULTI_ENUM "a, b") — csvCell anti-injection conservé.
  Concerne /clients/export ET /clients/bulk/export via buildClientsCsv.

## 2. Baseline non-régression (certifiée git, B-9-6)

| Gate | Baseline 8E | Après 8F | Écart |
|---|---|---|---|
| Vitest | 492/492 | **548/548** | +56 (32 custom-fields + 24 fts-cursor) — 0 échec |
| Playwright | 47/47 | **55/55** | +8 (4 T17 + 3 T18 + 1 T19) — 0 échec |
| TSC | 0 | **0** | — |
| ESLint | 0 | **0** | — |
| Cron daily (INC-12) | ok | **`{"ok":true,…,"textVersions":0}`** | e2e #36 + smoke prod |
| Bundle | ≤ 250 KB gzip initial | initial inchangé — TipTap (127 KB) + dnd-kit **lazy prouvés** (gates chunks client) | — |

## 3. Déploiement production (2026-12-25 06:52–06:54 UTC)

### Gates pré-vol
- Health externe `https://hpph.net/api/health` : `commit:phase8E` · db up · 29.8 GB libre
- QR scellé AVANT : `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3`
- hpp-app online 0 restarts · hpp-qr online 0 restarts · SQLite 3.45.1 (FTS5 ✓)
- Artefact sha256 `bd3903c29833…bbfd448e` vérifié local = distant

### Backup T0
- DB : `custom.db-pre-phase8F-20261225T065230Z` + `-065300Z` + snapshots `.backup`
  (integrity/quick_check ok) · Comptages T0 : User=10 Client=6 Invoice=0 AuditLog=121
- Standalone : `hpp-standalone-pre8F-20261225T065300Z` (dir) + tar 145M

### Migration (additive, idempotente ×2 exécutée réellement)
- ALTER gardé `Client.lastActivityAt` (nullable) · 2 tables + 3 index ·
  clients_fts + 13 triggers · FTS peuplé 6/6 · lastActivityAt 0 NULL ·
  integrity ok · FK 0 nouvelle violation (33 baseline documentée préservée)

### Smoke prod (11/11)
1. Health externe : `commit:phase8F` ✅
2. `/` · `/login` · `/sw.js` = 200 · qr.hpph.net = 200 ✅
3. Login admin (compte de test provisionné, pattern ensureAdminUser) ✅
4. CRUD custom field : 201 → values applied=1 → lecture « Importateur » ✅
5. Filtre custom : total=1, bon client ✅
6. FTS5 : `source:'fts5'`, client trouvé ✅
7. Cursor : start → 5 items + nextCursor → page 2 sans doublon ✅
8. Export CSV : colonne `custom_smoke8f_*` présente + valeur ✅
9. `/api/gestion/session` : role ADMIN ✅
10. Cron daily : `{"ok":true,…,"textVersions":0}` — INC-12 ✅
11. QR scellé APRÈS identique + hpp-qr 0 restart + qr local 200 ✅
+ PDF immuable : n/a (Invoice=0 sur prod — immuabilité couverte par e2e #29/#36 baseline)
+ Logs PM2 : error.log vide, 0 nouvelle erreur, hpp-app online 0 restart ✅

### Rollback prêt
- Code : `pm2 stop hpp-app && rm -rf /opt/HPP-APP/.next/standalone &&
  mv /opt/HPP-APP/.next/hpp-standalone-pre8F-20261225T065300Z /opt/HPP-APP/.next/standalone
  && sed -i "s/HPP_COMMIT: 'phase8F'/HPP_COMMIT: 'phase8E'/" /opt/HPP-APP/ecosystem.config.cjs
  && pm2 start /opt/HPP-APP/ecosystem.config.cjs && pm2 save`
- Objets 8F ADDITIFS → le code 8E roule sans la colonne (triggers inoffensifs)
- DB : `cp custom.db-pre-phase8F-<ts> custom.db` seulement si corruption

## 4. Incidents (7 — tous résolus, 0 impact produit)

| # | Description | Résolution |
|---|---|---|
| INC-8F-1 | Client Prisma périmé dans le process dev (500 sur tous les endpoints 8F après `prisma generate`) | Restart dev server — leçon : régénérer le client AVANT restart ; gate Vitest l'aurait attrapé |
| INC-8F-2 | Sonde RBAC UI réutilisait la key slug `probe` → 409 KEY_CONFLICT après 1er run (e2e T1/T3 flaky) | Label probe unique par montage (`__probe__ <ts>`) |
| INC-8F-3 | Collision de key intra-run T1/T2 (même stamp) | Stamps distincts par test |
| INC-8F-4 | **Bug réel UI** : l'API renvoie `fieldId`, l'input lisait `field.id` → PATCH `{undefined: value}` rejeté silencieusement (FIELD_UNKNOWN) | Mapping explicite dans la section ; attrapé par capture Playwright du body PATCH |
| INC-8F-5 | Quoting bash dans le deploy script (`\"Client\"` en single quotes) → ABORT propre à l'étape comptage APRÈS migration réussie | Fix + re-run idempotent (réel ×2 prouvé en prod) |
| INC-8F-6 | **Critique build** : le trace Next (distDir interne) copie l'arbre projet complet DONT `.env` local dans le tarball | Purge root (layout runtime seul) + gates SECRET-SCAN (.env/.db absents) ; corrigé AVANT upload/deploy |
| INC-8F-7 | Gate TipTap node_modules sur artefact (deps client-lazy non tracées) | Gates re-ciblés sur les CHUNKS client (réalité runtime) |

## 5. Prochaine étape
- **GO 8B — Conteneurs / Dépôtage / Groupes** (`Container`, `ContainerGroup`,
  `GroupMember`, auto-archive 7j, visibilité connexion, notifications) — ~4-5j.
