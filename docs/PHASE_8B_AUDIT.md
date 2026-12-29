# PHASE 8B AUDIT — Conteneurs / Dépôtage / Groupes
**Date** : 2026-12-25 · **Base** : prod `phase8F` (Vitest 548 / Playwright 55 / TSC 0 / Lint 0) · **Durée estimée** : ~4-5j

## 1. Contexte métier
HPP consolide des expéditions (Shipments, EXP-YYYY-NNNN) dans des conteneurs maritimes
(fret/groupage). Aujourd'hui aucun objet ne représente le conteneur ni le groupage :
la traçabilité « votre colis voyage dans le conteneur X » n'existe pas côté staff ni
côté client (portail). Phase 8B = modéliser `Container` (conteneur physique),
`ContainerGroup` (groupage/dépôtage, workflow statuts), `GroupMember` (colis membre
du groupage, avec **visibilité connexion** — le client voit ou non le lien),
**auto-archive 7j** après clôture (cron daily) et **notifications** clients/staff.

## 2. Inventaire existant réutilisé (0 duplication)
- `Shipment` (status COLLECTED→…→DELIVERED, client FK) — cible des membres
- `SequenceCounter` (D14, self-healing CORR-1) — nouveau type `GRP`
- `hpp-notify.ts` (notifySafe / notifyStaffSafe + push fire-and-forget D18)
- Cron daily `/api/cron/daily` (INC-12 résolu, purges non-bloquantes)
- Pattern soft-delete (archivedAt) · AuditLog · withGestion RBAC · BottomSheet UI
- Portail shipments `[id]` (ownership strict withClientScope, events isPublic)

## 3. Décisions à ratifier (recommandation direction : tout = A)

| # | Décision | Recommandation A | Alternative rejetée | Justification |
|---|---|---|---|---|
| D-P8B-1 | Workflow groupe | **6 statuts linéaires** PLANNED→LOADING→DEPARTED→ARRIVED→UNSTUFFING→CLOSED (transitions validées service, API 400 sinon) | Machine à états libre | Dépôtage = processus séquentiel physique ; validation = 0 état incohérent |
| D-P8B-2 | Conteneur ↔ groupe | `ContainerGroup.containerId` **optionnel** (groupage sans conteneur au départ, rattachement ensuite) | FK obligatoire | La vente précie souvent la connaissance du conteneur |
| D-P8B-3 | Unicité membre | **1 colis dans 1 seul groupe NON-CLOSED** (soft-remove puis ré-add possible) | Multi-groupes simultanés | Physiquement un colis ne voyage qu'une fois ; doublon = 409 explicite |
| D-P8B-4 | Visibilité connexion | `GroupMember.clientVisible` **booléen par membre** (défaut true) — portail client expose conteneur/groupage UNIQUEMENT si visible && groupe non-archivé | Tout-ou-rien global | Granularité par colis ; certains clients VIP à masquer (concurrence) |
| D-P8B-5 | Auto-archive | Cron daily : groupes CLOSED depuis **≥ 7j** → archivedAt=now (soft, non-bloquant, audit GROUP_AUTO_ARCHIVED) | Hard delete | Interdit global hard delete ; listes actives propres |
| D-P8B-6 | Notifications | Membre ajouté / transition statut / clôture → **notifySafe clients** (membres visibles) + staff sur clôture | Email direct | SMTP dormant (file PENDING) — pattern 8C éprouvé |
| D-P8B-7 | RBAC | Lecture tout staff · **écriture (créer/modifier/statuts/membres) = ADMIN + OPERATIONS** | ADMIN+COMMERCIAL | Conteneurs = activité logistique (rôle OPERATIONS) ; COMMERCIAL lecture pour conseiller le client |
| D-P8B-8 | Numérotation | `GRP-YYYY-NNNN` via SequenceCounter (**type GRP ajouté**, self-healing conservé) | UUID/cuid en référence | Cohérence D14 (EXP/FAC/MSG…) + auditabilité |

## 4. Risques & mitigations

| # | Risque | Mitigation |
|---|---|---|
| R-1 | Régression baseline 548/55 | Nouvelles tables uniquement ; Shipment : relation additive (0 colonne) ; cron daily extension additive try/catch |
| R-2 | Colis dans 2 groupes actifs | Contrôle service (409) + unique `[groupId, shipmentId]` |
| R-3 | Fuite cross-client portail | `withClientScope` existant + `clientVisible` + groupe archivé exclu ; 0 nouveau endpoint portail (enrichissement du GET existant) |
| R-4 | Notifications spammées | notifySafe fire-and-forget, 1 notif client par évènement (pas par membre pour les transitions : batch par client) |
| R-5 | INC-12 (cron) | auto-archive après les purges existantes, échec = log sans bloquer la réponse |
| R-6 | QR scellé | Aucune écriture hors /opt/HPP-APP ; seal vérifié avant/après deploy |

## 5. Rollback
Migration 100% additive (3 tables + index + compteur) — code 8F compatible ;
restore DB uniquement si corruption (backup T0 `custom.db-pre-phase8B-<ts>`).
