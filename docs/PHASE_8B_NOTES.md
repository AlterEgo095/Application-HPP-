# PHASE 8B NOTES — Conteneurs / Dépôtage / Groupages
**Statut** : ✅ DÉPLOYÉE PRODUCTION — commit `phase8B` (2026-12-25 08:20 UTC)
**Prérequis** : PHASE_8B_AUDIT.md · PHASE_8B_PLAN.md · décisions D-P8B-1..9 (DECISIONS_LOG)

## 1. Périmètre livré (8B-1 → 8B-3)

### 8B-1 — Modèles + service
- `prisma/schema.prisma` : `Container` (ISO 6346 regex, 4 tailles, statuts
  linéaires PLANNED→IN_TRANSIT→ARRIVED→CLOSED) · `ContainerGroup` (référence
  **GRP-YYYY-NNNN** via SequenceCounter type GRP, 6 statuts linéaires, closedAt à
  la clôture, archivedAt auto-7j) · `GroupMember` (unique groupId+shipmentId,
  soft-remove removedAt, **clientVisible** = visibilité connexion) · relation
  additive `Shipment.groupMembers` (0 colonne ajoutée à Shipment).
- `deploy-vps/phase8B-migration.sql` additive idempotente ×2 + runner
  `scripts/apply-phase8B-migration.ts` (garde FTS intact à chaque passe).
- `src/lib/hpp-containers.ts` : CRUD conteneurs/groupages, transitions linéaires
  validées (400 TRANSITION_INVALID), membres (1 groupe actif/colis → 409,
  ré-ajout via upsert, visibilité toggle), `getShipmentGroupInfo` (portail),
  `autoArchiveClosedGroups` (7j, audit GROUP_AUTO_ARCHIVED). Séquence GRP ajoutée
  à `hpp-sequence.ts` (self-healing CORR-1 conservé).

### 8B-2 — API + UI
- 6 endpoints : containers (GET staff/POST ADMIN+OPERATIONS), containers/[id]
  (GET/PATCH), container-groups (GET/POST), [id] (GET détail+members/PATCH),
  members (POST), members/[memberId] (PATCH visibility/remove). RBAC D-P8B-7.
- UI `/gestion/containers` : onglets Groupages/Conteneurs, création BottomSheets,
  transitions 1-clic, détail groupage (membres, recherche colis, toggle
  visibilité Eye/EyeOff, soft-remove), sonde RBAC **0-side-effect** (POST
  payload invalide → 400=droits OK / 403=lecture seule). Carte /gestion/more.

### 8B-3 — Portail + notifications + cron
- `GET /api/portail/shipments/[id]` : champ additif `containerInfo` (membre
  visible + groupe non-archivé uniquement — 0 fuite, getShipmentGroupInfo).
- UI portail : carte « Conteneur & Groupage » (référence, conteneur, statut,
  ETD/ETA) — `data-testid="portail-container-info"`.
- Notifications : membre ajouté (client visible), transitions, clôture (clients
  visibles + staff) — `await notifyGroupStatusChange` déterministe (D-P8B-9).
- Cron daily : `autoArchiveClosedGroups()` **non-bloquante** (try/catch) —
  réponse enrichie `groupAutoArchived` (INC-12 préservé).

## 2. Baseline non-régression

| Gate | Baseline 8F | Après 8B | Écart |
|---|---|---|---|
| Vitest | 548/548 | **562/562** | +14 (containers-8b) — 0 échec |
| Playwright | 55/55 | **58/58** | +3 (20-containers : flux UI complet, portail visibilité, RBAC 401) — 0 échec, 0 flaky |
| TSC / ESLint | 0 / 0 | **0 / 0** | ignores: `dist/**` ajouté (artefacts build) |
| Cron daily | ok | **`{"ok":true,…,"groupAutoArchived":0}`** | INC-12 + 8B |
| Bundle | initial inchangé — TipTap lazy prouvé (gate chunks client) | — |

## 3. Déploiement production (2026-12-25 08:19–08:20 UTC)

### Gates pré-vol
- Health externe `commit:phase8F` · QR scellé `20232949…16a3f6f3` · hpp-app/hpp-qr
  0 restarts · sha256 artefact local=distant (`d83b191a…089f63727`) · 29 GB disque

### Backup T0
- `custom.db-pre-phase8B-20261225T081947Z` + snapshot (integrity ok) ·
  Comptages T0 : Client=7 Shipment=2 AuditLog=130 · standalone dir + tar 58M

### Migration (additive, idempotente)
- 3 tables + index créés, **0 nouvelle FK violation** (33 baseline préservée),
  tables vides (neuves), **FTS 8F intact** (clients_fts 7/7)

### Smoke prod (11/11)
1. Health externe `commit:phase8B` ✅ · 2. `/` `/login` `/sw.js` qr.hpph.net 200 ✅
3. CRUD prod : conteneur 201 · groupage **GRP-2026-0001** · colis EXP-2026-0007 ·
   membre 201 · transition LOADING 200 ✅
4. RBAC prod : COMMERCIAL jetable (créé par ADMIN puis désactivé) → lecture 200 /
   écriture **403** ✅
5. Régressions 8F : FTS5 `source:'fts5'` ✅ · cursor start→nextCursor ✅
6. Cron daily `{"ok":true,…,"groupAutoArchived":0}` ✅ (INC-12 + 8B)
7. Régressions 8E/8F anon 401 (text-templates, custom-fields) ✅
8. **QR scellé inchangé** + hpp-qr 0 restart + qr local 200 ✅
9. Logs PM2 : error.log vide, hpp-app online 0 restart ✅
10. badcreds 401 ✅ · 11. Cleanup smoke soft (membre removed, client archivé) ✅

### Rollback prêt
- Code : swap inverse vers `hpp-standalone-pre8B-20261225T081947Z` + HPP_COMMIT phase8F + pm2 save
- DB : `cp custom.db-pre-phase8B-<ts> custom.db` seulement si corruption (tables 8B additives — code 8F compatible)

## 4. Incidents (2 majeurs — résolus, 0 impact prod)

| # | Description | Résolution |
|---|---|---|
| **INC-8B-0 (critique)** | `prisma db push` (usage historique du projet) tente de **DROP les tables virtuelles FTS5** `clients_fts*` invisibles au modèle Prisma → push avorté MAIS drop partiel appliqué → triggers 8F cassés (tout INSERT Client aurait échoué) | Réparation immédiate : re-run migration 8F (idempotente) → FTS recréé 576/576, triggers fonctionnels, integrity ok. **INVARIANT R-8B-0 : db push interdit définitivement** — SQL versionné + runner + generate uniquement. Migration 8B livrée via runner dès le départ |
| **INC-8B-2** | e2e T1 flaky : clic `g-save` en auto-wait **« element is not stable »** en boucle (scroll/animation vaul + sheet unmount pendant la complétion du clic) → timeout 150s | `dispatchEvent('click')` (bypass actionability, handler déterministe) + assertion du RÉSULTAT métier (carte visible). 3 runs verts consécutifs + suite complète verte |
| (mineur) | Client Prisma périmé dans le process dev après `prisma generate` 8B (récurrence INC-8F-1) | Restart dev server — leçon consolidée |
| (mineur) | ESLint 1276 erreurs sur artefacts `dist/hpp8f-root-*` jamais ignorés | `ignores: dist/**` + purge des dirs artefacts |

## 5. Prochaine étape
- **GO 8G — Never Leave the App** (email SMTP, ⌘K command palette, notes
  collaboratives) (~2-3j) puis 8D (Consentement + Tracking + AI Assistant) puis
  8H (Offline étendu) → **GO PRODUCTION FINALE COMPLÈTE**.
