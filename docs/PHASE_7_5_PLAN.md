# PHASE 7.5 — PLAN ADMIN SUPER POUVOIRS (1 page)

**Objectif** : rendre l'ADMIN 100 % autonome (staff, audit, settings, rapports, santé) — sans code ni SQL.
**Durée** : 4-5 jours. **Après → GO production finale complète.**

## Conditions d'entrée

| Item | État | Note |
|---|---|---|
| Vitest baseline | ✅ vérifié au démarrage | suite complète relancée, DB test-custom.db isolée |
| `npm audit` 0 vuln | ✅ vérifié au démarrage | aucun fix cassant appliqué |
| QR scellé | ✅ hors périmètre (aucun déploiement qr.hpph.net) | sha256 re-vérifié avant tout déploiement prod |
| Credentials direction (NIF/RCCM/adresse/CGV/paiements) | ⏳ B-7 | **non bloquant** : seed Settings avec valeurs vides `required=true` → l'ADMIN les saisit lui-même dans l'UI (c'est le but du GAP-ADMIN-3) |

## Périmètre & ordre

| # | Gap | Contenu | Durée |
|---|---|---|---|
| 1 | **GAP-ADMIN-1 Staff** | User enrichment (`deactivatedAt/By/Reason`, `lastLoginAt/Ip`), 10 endpoints `/api/gestion/users[...]`, protections (LAST_ADMIN / SELF_DEACTIVATION / SELF_ROLE_CHANGE), reset password 16 chars + tokenVersion++, UI `/gestion/more/users` | 4-6h |
| 2 | **GAP-ADMIN-2 Audit** | `/api/gestion/audit` cursor-based + filtres + `critical`, export CSV rate-limit 1/min, UI `/gestion/audit` | 2-3h |
| 3 | **GAP-ADMIN-3 Settings** | Modèle `CompanyConfig`, seed 21 configs, 4 endpoints, validation par type/regex, UI `/gestion/more/settings`, intégration PDF (`getCompanyConfig` cache 60s, immuabilité PDFs émis, bandeau warning) → **résout B-7** | 3-4h |
| 4 | **GAP-ADMIN-5 Health** | `/api/gestion/system/health` + run-cron/run-backup/run-purge, UI `/gestion/more/system` | 2-3h |
| 5 | **GAP-ADMIN-4 Reports** | 4 endpoints agrégations + UI Recharts + export CSV | 6-8h |
| 6 | Tests + docs + déploiement | Vitest ≥80 % nouveaux services, Playwright 17 scénarios, RBAC_MATRIX, DECISIONS_LOG | J4-J5 |

## Décisions d'architecture (déviation à ratifier)

- **D-P7.5-1** : le modèle `User` possède déjà `isActive` (Phase 2) — on le **réutilise** au lieu d'ajouter un doublon `active` ; champs administratifs ajoutés : `deactivatedAt`, `deactivatedBy`, `deactivationReason`, `lastLoginAt`, `lastLoginIp`.
- **D-P7.5-2** : « sessions actives » = `RefreshToken` non révoqués non expirés (scope GESTION) — révocation unitaire = `revokedAt=now` ; le JWT access (2 h) reste valide jusqu'à expiration sauf `tokenVersion++` (force-logout).
- **D-P7.5-3** : mode « lien d'invitation » : si SMTP dormant (B-5) → 503 `SMTP_DORMANT` avec fallback clair vers le mode password temporaire (défaut).
- **D-P7.5-4** : `hpp-company.ts` devient un module dynamique : `getCompanyData()` lit `CompanyConfig` (cache mémoire 60 s, invalidé sur PATCH) avec fallback `hppConfig.legal` ; les PDFs **déjà émis** ne sont jamais régénérés (immuabilité D-P3-4 inchangée).
- **D-P7.5-5** : AuditLog → nouveaux indexes `[actorId]`, `[action]`, `[actorId, createdAt]` (cursor pagination).
- **D-P7.5-6** : gap Report : `recharts` déjà présent (dashboard) — réutilisé, aucune dépendance ajoutée.

## Sécurité (règles absolues)

- Tous les nouveaux endpoints staff/audit/settings/system/reports → `withGestion(['ADMIN'])` (reports : ADMIN + COMMERCIAL).
- Protections staff : dernier ADMIN actif, self-deactivate, self-role-change → 400 codes explicites + audit.
- Reset password : 16 chars alphanum+symb, bcrypt, `tokenVersion++`, révocation refresh tokens, retour **une seule fois**.
- Settings : validation zod par type + regex optionnelle ; configs `required` vides → warning UI + bandeau PDF.
- Audit : pagination cursor (jamais offset), export CSV ≤ 10 000 lignes, rate limit 1/min.

## Critères de sortie

1. ADMIN crée/modifie/désactive/reset password staff + gère sessions depuis l'UI.
2. ADMIN filtre/exporte l'audit global sans SQL.
3. ADMIN saisit NIF/RCCM/CGV/adresse/devise/paiements → **futurs PDFs** les reflètent, **anciens PDFs intacts**.
4. ADMIN voit 4 rapports + health + lance cron/backup/purge depuis l'UI.
5. Vitest : nouveaux services ≥ 80 % ; suite complète verte ; Playwright : 17 nouveaux scénarios verts.
6. QR scellé intact ; `RBAC_MATRIX.md` + `DECISIONS_LOG.md` + `PHASE_7_5_NOTES.md` à jour.
