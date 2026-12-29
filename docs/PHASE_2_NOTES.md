# PHASE 2 NOTES — CRM Complet

> Généré le 2026-12-20. Référentiel : PROMPT PHASE 2 §3.1→§3.12.
> Discipline Prove-It appliquée : `data-hpp-*` dans le DOM, tests qui vérifient le rendu réel.

---

## 1. Livrables réalisés

### 1.1 Prisma (§4)

| Modèle | Changement |
|---|---|
| `Client` | + `nif`, `rccm`, `cgvAcceptedAt` (D7), `assignedToUserId`, `archivedAt`, `archivedBy`, relations `crmNotes`/`tags`/`followUps`/`mergeLogs*`, index status/assignee/archived/name |
| `QuoteRequest` | + `convertedAt`, `convertedBy`, `archivedReason`, relation self `duplicateOfId` ↔ `duplicates`, index status+createdAt |
| `ClientNote` | NOUVEAU — type NOTE/CALL/EMAIL/MEETING/OTHER, pin, soft delete |
| `ClientTag` | NOUVEAU — unique (clientId, tag), couleur hex |
| `FollowUp` | NOUVEAU — titre, échéance, assignee, status PENDING/DONE/CANCELLED, completedAt/By |
| `ClientMergeLog` | NOUVEAU — primary/secondary, migratedCounts JSON, raison |
| `User` | + relations assignee/archiver/notes/tags/followups/merges |

Migration : `prisma db push` incrémental additif (0 perte), exécuté en local + sera rejoué sur VPS avec backup préalable.

### 1.2 Services métier (§9.1) — couverture ≥ 80 %

| Service | Couverture lignes | Rôle |
|---|---|---|
| `hpp-csv.ts` | 100 % | échappement anti-injection formules (interdit 22) |
| `hpp-notes.ts` | 100 % | tri épinglées d'abord, soft delete |
| `hpp-soft-delete.ts` | 100 % | client/note/followup (interdit 18) |
| `hpp-client-merge.ts` | 95 % | fusion atomique + rollback (interdit 21) |
| `hpp-followup.ts` | 94 % | catégorisation overdue/today/upcoming |
| `hpp-pipeline-transitions.ts` | 91 % | machine stricte (interdit 19) |
| `hpp-timeline.ts` | 90 % | timeline unifiée 11 sources |
| `hpp-tags.ts` | 90 % | unicité, renommage global propagé (interdit 24) |
| `hpp-dedupe.ts` | 88 % | email puis phone, normalisation LOWER/REPLACE en SQL |

Tests Vitest : **116/116 verts** (11 fichiers, DB dédiée `db/test-custom.db`, cleanup FK-safe `tests-unit/cleanup.ts`).

### 1.3 API (§3.12) — 39 routes

38 endpoints spécifiés + 1 endpoint additionnel `GET /api/gestion/staff` (liste staff allégée id/name/role pour les pickers — la route `/users` ADMIN reste réservée à la gestion des comptes).
Toutes : RBAC staff (`withGestion`), zod, rate limit (`gestion-export` 1/min, `gestion-preview` 60/min), AuditLog sur write. Mutations preview → 403. Machine pipeline : transition invalide → 400 INVALID_TRANSITION.

### 1.4 Composants UI (§5) — 18 créés

`BottomSheet` (vaul lazy), `BottomSheetVaul`, `SwipeableRow` (CSS, sans framer-motion), `PullToRefresh`, `ClientRow`, `PipelineCard`, `KpiCard`, `TimelineEvent`/`TimelineList`, `TabBar` (CSS pill), `DedupeDialog`, `FilterSheet`, `NoteCard`, `NoteEditor`, `NoteConfirmDelete`, `TagBadge`/`TagPicker`, `FollowUpCard`/`FollowUpEditor`, `MergeDialog` (3 étapes + confirmation « FUSIONNER »), `BulkActionBar`/`AssignSheet`, `RoleBadge`, `DashboardChart` (Recharts lazy), `ClientsImportSheet`, `ClientContextMenu`.

Optimisation bundle : framer-motion **retiré** des routes CRM (SwipeableRow/TabBar en transitions CSS) ; vaul + dialogs (Merge/Dedupe/TagPicker/Import/ContextMenu) en `next/dynamic`.

### 1.5 Pages (§3.1→§3.5, §3.7, §3.8, §3.10)

| Page | Statut |
|---|---|
| `/gestion/clients` | liste complète : recherche 300 ms, FilterSheet, tri, infinite scroll 20/page, swipe archiver/assigner, long-press menu, multi-select + bulk, export/import CSV, offline lecture seule (IndexedDB) |
| `/gestion/clients/[id]` | fiche 360° 10 onglets (Timeline/Notes/Suivi/Demandes/Devis/Commandes/Expéditions/Documents/Paiements/Réclamations), bandeau D7, tags, FAB, menu (Modifier/Aperçu/Fusionner/Archiver/Copier) |
| `/gestion/clients/[id]/preview` | aperçu portail read-only + banner permanent + 403 mutations + audit |
| `/gestion/pipeline` | kanban 4 colonnes, swipe TRIAGED/ARCHIVED, conversion + déduplication 3 options, filtres, machine stricte |
| `/gestion/dashboard` | RSC + 5 KPI cards + BarChart 30 j (lazy) + tâches + à-traiter + auto-refresh 60 s |
| `/gestion/my-clients` | portefeuille : KPIs, leads à approuver, clients actifs, tâches en retard |
| `/gestion/followups` | mes tâches 4 onglets + swipe fait/annuler |
| `/gestion/more/tags` | gestion globale : renommer/couleur/supprimer propagés |
| Nav | `BottomNav` 5 tabs (Tableau/Demandes/Clients/Portefeuille/Plus) + page « Plus » avec accès rapides |

## 2. Métriques

| Métrique | Cible | Mesuré |
|---|---|---|
| Vitest | ≥ 80 % services | **116/116 verts, services 88-100 %** |
| Playwright | 12 scénarios | **16/16 verts** (12 scénarios, dont certains en plusieurs étapes) |
| Bundle JS initial | < 200 KB gzip | **clients 199.6 · pipeline 196.9 · my-clients 197.5 · followups 195.0 · more/tags 193.7** ✅ (mesure : somme des `<script src>` gzip du HTML prérendu, build prod local) |
| Build production | vert | ✅ (HPP_DIST_DIR=.next-prod-local) |
| ESLint | 0 erreur | ✅ |
| tsc --noEmit | 0 erreur | ✅ |

Vérification navigateur (agent-browser, viewport 390×844) : login COMMERCIAL → dashboard (5 KPI + graphique) → pipeline kanban (12 demandes, 4 colonnes) → conversion HPP-2026-0012 → client « Marie Kabuya » créé + note timeline + audit → liste clients (avatars, tags, badges overdue) → fiche 360° 10 onglets → note CALL créée + audit → aperçu portail (banner, POST 403, audits) → portefeuille → followups → tags.

## 3. Décisions / déviations (renvoi DECISIONS_LOG)

- **D-1** : `convertedClientId` conservé (alias `convertedToClientId`).
- **D-2** : machine pipeline stricte §3.3 (TRIAGED→NEW et ARCHIVED→* supprimés de Phase 1).
- **D-3** : import CSV transactionnel tout-ou-rien avec preview 5 lignes.
- **D-4** : conversion autorisée depuis NEW **et** TRIAGED via l'endpoint dédié (§3.3 affiche le bouton pour les 2 statuts) — machine PATCH inchangée.
- **D-5** : endpoint `GET /api/gestion/staff` ajouté (pickers d'assignation staff sans exposer emails/TOTP).
- **D-6** : framer-motion remplacé par CSS pour respecter le budget 200 KB (SwipeableRow, TabBar).

## 4. Prove-It — data-hpp-* livrés

`data-hpp-clients-list`, `-client-row`, `-client-name`, `-clients-total`, `-pipeline-board`, `-pipeline-column`, `-pipeline-card`, `-pipeline-ref`, `-convert-btn`, `-converted-link`, `-kpi-card`, `-kpi-value`, `-timeline-event`, `-note-card`, `-note-content`, `-tag-badge`, `-tag-picker`, `-followup-card`, `-followup-title`, `-followup-due`, `-merge-dialog`, `-merge-confirm-input`, `-preview-banner`, `-preview-item`, `-bulk-bar`, `-bulk-checkbox`, `-overdue-badge`, `-client-fiche`, `-dashboard-chart`, `-swipeable`.

## 5. Restant (assumé / hors périmètre)

- **Devices réels** (iPhone + Android, captures vidéo 60 s) : direction (B-5) — protocole §7 PHASE_0_PLAN.
- **Lighthouse 8 pages sur VPS** : à mesurer au déploiement (staging), outils installés côté serveur.
- **Déploiement staging → prod** : sous-phase 2.7 en cours (backup + migrate + smoke).
- Lead scoring, custom fields, WhatsApp API : hors périmètre Phase 2 (§15).

---

## 6. DÉPLOIEMENT (2.7) — exécuté le 2026-12-20

| Étape | Staging (3007) | Prod (3008) |
|---|---|---|
| Backup DB avant migration | `custom-dev-pre-phase2-20261220-1144xx.db.gz` | `custom-prod-pre-phase2-20261220-114456.db.gz` + sha256 journalisé |
| Comptages avant | User 4 · Client 1 · QR 0 · AuditLog 9 | User 5 · Client 2 · QR 2 · Quote 0 · Shipment 2 · AuditLog 26 |
| Migration SQL (prisma migrate diff, 158 lignes, additive) | appliquée ✅ | appliquée ✅ |
| `PRAGMA integrity_check` / `foreign_key_check` | ok / 0 violation | ok / 0 violation |
| Comptages après | identiques ✅ | identiques ✅ |
| Standalone phase2 (tar.gz 54 MB, `HPP_DIST_DIR=.next-prod-local`) | extrait ✅ (bak phase1 conservé) | extrait ✅ (bak phase1 conservé) |
| PM2 | `hpp-app-staging` online | `hpp-app` online, `HPP_COMMIT=phase2` (ecosystem rechargé) |
| Smoke interne | health ✅ · routes 200 · garde 307/401 · login 200 · **7/7 APIs Phase 2 → 200** | idem ✅ + données réelles visibles (2 clients) |
| Smoke externe (Cloudflare) | — (DNS staging absent, B-4) | `https://hpph.net/api/health` → 200 **commit phase2** · `/` 200 (0.83 s) · `/login` 200 · `/contact` 200 · garde 307 · cf-ray OK |

### 🔒 Scellé QR (avant/après déploiement)
- sha256 `/opt/HPP-QR/data/hpp.db` : `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` — **IDENTIQUE avant et après** ✅
- `pm2 describe hpp-qr` : status online, **0 restarts**, uptime **7 jours** ✅
- `https://qr.hpph.net/` externe → 200 ✅
- Aucun fichier du QR touché (aucune opération sur /opt/HPP-QR).

### Rollback (si besoin)
1. `tar` phase1 conservé : `/opt/HPP-APP/.next/standalone-phase1-bak` (et idem staging).
2. DB : `/opt/deployments/backups/custom-prod-pre-phase2-20261220-114456.db.gz` (prod) / `custom-dev-pre-phase2-*.db.gz` (staging).
3. Procédure : `pm2 stop hpp-app` → rm standalone → mv bak → gunzip DB → pm2 start ecosystem.
