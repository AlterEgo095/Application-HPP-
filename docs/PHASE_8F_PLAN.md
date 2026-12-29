# PHASE 8F PLAN — Custom Fields CRM extensible (1 page)
**Prérequis** : PHASE_8F_AUDIT.md validé · **Base** : prod `phase8E` · **Statut** : en attente validation direction — AUCUN CODE AVANT

## Sous-phases (ordre séquentiel, gates à chaque étape)

| # | Contenu | Durée | Gate de sortie |
|---|---|---|---|
| **8F-1** | Prisma additif (CustomFieldDefinition, CustomFieldValue) + migration SQL versionnée idempotente ×2 + service `hpp-custom-fields.ts` (coercition zod 8 types, max 20/entityType) + Vitest ≥85 % nouveaux | ~8h | Tests verts + TSC 0 + Lint 0 + baseline intacte |
| **8F-2** | API `/api/gestion/custom-fields` (CRUD ADMIN) + `/api/gestion/custom-fields/values/:entityType/:entityId` (ADMIN+COMMERCIAL, audit sans valeurs) + UI `/gestion/more/custom-fields` + `<CustomFieldsSection />` | ~8h | Tests + e2e CRUD + RBAC 401/403 vérifiés |
| **8F-3** | FTS5 (ClientFts external content + 3 triggers + échappement MATCH + fallback LIKE + rebuild) + colonne additive `Client.lastActivityAt` (backfill SQL) + cursor keyset dual-mode (offset en compat) | ~6h | Recherche FTS = LIKE résultats cohérents + bench écritures + baseline |
| **8F-4** | Câblage fiche client (section Champs personnalisés) + filtres liste (filterable) + colonnes liste + export CSV `cf_*` (csvCell déjà protégé) | ~4h | e2e golden path + export + fiche |
| **Deploy** | Backup T0 → migration → swap → smoke (health/pages/RBAC/cron/QR scellé) — pattern 8E | ~1h | Tous gates verts + QR `20232949…` inchangé |

## Décisions (recommandation direction : tout = A)
- **D-P8F-1** FTS5 natif (VPS SQLite 3.45.1 confirmé) + fallback LIKE
- **D-P8F-2** Cursor keyset via `lastActivityAt` + dual-mode offset compat
- **D-P8F-3** 8 types (STRING/TEXT/NUMBER/DATE/BOOLEAN/ENUM/MULTI_ENUM/FILE)
- **D-P8F-4** FILE = pipeline 8A (documents route), valeur = documentId
- **D-P8F-5** Modèle 4 entités (CLIENT/QUOTE/SHIPMENT/ORDER) — UI câblée CLIENT en 8F, autres ensuite

## Non-négociables
1. Migrations SQL versionnées uniquement — `db push` interdit en prod
2. Valeurs NULL par défaut — 0 régression clients existants (492 Vitest / 47 Playwright)
3. MATCH FTS5 échappé (phrase quotée) — jamais d'input brut
4. Coercition zod par type — validation lecture = écriture
5. 0 PII portail — custom fields staff-only ; audit sans valeurs
6. Cron daily intouché (INC-12) — purge orphelines non-bloquante
7. QR scellé vérifié avant/après deploy
8. Rollback par sous-phase documenté (audit §7)
