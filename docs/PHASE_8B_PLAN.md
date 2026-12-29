# PHASE 8B PLAN — Conteneurs / Dépôtage / Groupes (1 page)
**Prérequis** : PHASE_8B_AUDIT.md · **Base** : prod `phase8F` · **Baseline non-régression : 548 Vitest + 55 Playwright**
**Statut** : GO direction reçu (« suite », 2026-12-25) — décisions D-P8B-1..8 ratifiées (tout = A)

## Sous-phases

| # | Contenu | Gate de sortie |
|---|---|---|
| **8B-1** | Schéma additif (Container, ContainerGroup, GroupMember + relation Shipment.groupMembers) + migration SQL idempotente ×2 + type séquence `GRP` + service `hpp-containers.ts` (transitions linéaires, membres 1-groupe-actif, visibilité, auto-archive 7j) + Vitest | Tests verts · TSC 0 · Lint 0 · baseline intacte |
| **8B-2** | API : containers (2 routes) + container-groups (2) + members (2) — RBAC lecture staff / écriture ADMIN+OPERATIONS (D-P8B-7) + UI `/gestion/containers` (onglets Conteneurs/Groupes, BottomSheets, transitions, gestion membres + toggle visibilité) + Playwright | e2e CRUD + transitions + RBAC 401/403 |
| **8B-3** | Portail : enrichissement GET shipment (containerInfo si membre visible + groupe non-archivé — D-P8B-4) + carte UI portail + notifications (notifySafe client + staff clôture) + auto-archive 7j dans cron daily (non-bloquant, INC-12) + tests | e2e visibilité client + cron ok:true |
| **8B-4** | Gates complets (Vitest 548+ / Playwright 55+ / TSC / Lint) + rapport chiffré | tous verts |
| **Deploy** | Kit 8B (migration idempotente, build.sh SECRET-SCAN, deploy.sh) → backup T0 → migration → swap → smoke (health/pages/RBAC/cron/QR scellé) | QR `20232949…` inchangé |

## Non-négociables
1. Migrations SQL versionnées idempotentes — `db push` interdit en prod
2. **0 régression : 548 Vitest + 55 Playwright** toujours verts
3. Soft-delete uniquement (archivedAt / removedAt) — 0 hard delete
4. Portail : withClientScope strict + clientVisible + groupe archivé exclu (0 fuite cross-client)
5. Transitions statuts validées service (400 sinon) — audit `CONTAINER_*` / `GROUP_*`
6. Cron daily intouché dans sa structure — auto-archive additive non-bloquante (INC-12)
7. QR scellé vérifié avant/après deploy · backup T0 · rollback documenté
8. Notifications via notifySafe (jamais bloquant, jamais en transaction)
