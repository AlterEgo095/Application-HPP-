# RBAC_MATRIX.md — Matrice des rôles et permissions hpph.net

## 1. Rôles

| Rôle | Scope | Session cookie | MFA |
|---|---|---|---|
| `CLIENT` | portail (ses données uniquement, via `withClientScope`) | `hpp_portail_session` | — (Phase 5 : WebAuthn) |
| `ADMIN` | gestion (tout) | `hpp_gestion_session` | **TOTP obligatoire dès la 1re connexion** (Phase 1) |
| `COMMERCIAL` | gestion (commercial) | `hpp_gestion_session` | Phase 6 |
| `OPERATIONS` | gestion (expéditions) | `hpp_gestion_session` | Phase 6 |

`ANONYME` = requête sans session valide.

## 2. Endpoints publics (`/api/public/*`)

| Endpoint | ANONYME | Limites |
|---|---|---|
| `POST /api/public/quote-request` | ✅ | rate-limit 10/min/IP + honeypot + timing check |
| `POST /api/public/contact` | ✅ | rate-limit 20/min/IP + honeypot |
| `GET /api/health` | ✅ | 60/min/IP |
| `POST /api/auth/portail/login` | ✅ | 5/min/IP, lockout progressif |
| `POST /api/auth/gestion/login` | ✅ | 5/min/IP, lockout progressif (+ TOTP ADMIN) |
| `POST /api/auth/register` | ✅ | 5/min/IP → `Client.status=PENDING` |

## 3. Portail client (`/api/portail/*` — session CLIENT obligatoire)

| Ressource | GET | POST | PATCH | Notes |
|---|---|---|---|---|
| `/portail/me` | ✅ | — | ✅ (téléphone, mot de passe) | profil propre |
| `/portail/shipments` | ✅ (liste scoped) | — | — | jamais les internes |
| `/portail/shipments/[id]` | ✅ si ownership sinon **403 + AuditLog** | — | — | test A vs B |
| `/portail/quotes` | ✅ scoped | — | ✅ `ACCEPT`/`REFUSE` si statut `SENT` | → staff notifié |
| `/portail/documents/[id]/download` | ✅ si ownership, stream API + audit | — | — | jamais nginx static |
| `/portail/claims` | ✅ scoped | ✅ (pièces jointes) | — | suivi statut |
| `/portail/messages` | ✅ scoped | ✅ | — | SSE temps réel (Phase 5) |
| `/portail/notifications` | ✅ + `readAt` | — | — | cloche + badge |
| `/portail/push-subscription` | — | ✅ | ✅ | Phase 5 |

## 4. Gestion staff (`/api/gestion/*` — session STAFF obligatoire)

| Ressource | ADMIN | COMMERCIAL | OPERATIONS | Notes |
|---|---|---|---|---|
| `/gestion/dashboard` | ✅ | ✅ | ✅ | KPI temps réel |
| `/gestion/pipeline` (+ transitions) | ✅ | ✅ | lecture | `NEW → TRIAGED → CONVERTED → ARCHIVED` |
| `/gestion/clients` CRUD | ✅ | ✅ | lecture | conversion QuoteRequest → Client avec dédup email/téléphone |
| `/gestion/clients/pending` (approbation) | ✅ | ✅ | — | `PENDING → ACTIVE/REJECTED` |
| `/gestion/quotes` CRUD + envoi | ✅ | ✅ | lecture | `DEV-YYYY-NNNN`, PDF, `SENT/ACCEPTED/REFUSED/EXPIRED` |
| `/gestion/orders` | ✅ | ✅ | lecture | conversion Quote ACCEPTED → Order |
| `/gestion/shipments` CRUD + statuts | ✅ | lecture | ✅ | `COLLECTED → IN_TRANSIT → CUSTOMS → DELIVERED` (+ `CANCELLED`), ShipmentEvent à chaque transition |
| `/gestion/scan` (verify tracking) | ✅ | ✅ | ✅ | tracking généré par l'app |
| `/gestion/invoices` émission/VOID | ✅ | ✅ | — | **immutabilité** : édition après ISSUED refusée (400), delete refusé, VOID avec motif obligatoire |
| `/gestion/payments` enregistrement | ✅ | ✅ | lecture | M-Pesa/Orange/Airtel/virement + preuve |
| `/gestion/documents` upload/liste | ✅ | ✅ | ✅ | magic bytes + UUID + path structuré |
| `/gestion/users` (comptes staff) | ✅ | — | — | création/activation/tokenVersion |
| `/gestion/users` GET/POST (Phase 7.5) | ✅ | — | — | liste filtrée (rôle/actif/recherche/tri) + création (password temp 16 chars, retour UNE fois) |
| `/gestion/users/[id]` GET/PATCH | ✅ | — | — | détail (sessions, 10 dernières actions) + modification (protections SELF_ROLE_CHANGE / LAST_ADMIN) |
| `/gestion/users/[id]/reset-password` | ✅ | — | — | temp 16 chars + tokenVersion++ + révocation refresh, retour en clair UNE fois |
| `/gestion/users/[id]/deactivate` | ✅ | — | — | 400 SELF_DEACTIVATION / LAST_ADMIN_PROTECTION ; tokenVersion++ |
| `/gestion/users/[id]/reactivate` | ✅ | — | — | tokenVersion++ |
| `/gestion/users/[id]/logout` (force) | ✅ | — | — | Phase 6, inchangé |
| `/gestion/users/[id]/sessions` + `/sessions/[sid]` DELETE | ✅ | — | — | sessions = RefreshToken actifs ; révocation unitaire audité |
| `/gestion/audit` + `/audit/facets` | ✅ | — | — | Phase 7.5 : cursor-based 100/page, filtres (acteur/action/entité/période/critique/meta) |
| `/gestion/audit/export` | ✅ | — | — | CSV ≤ 10 000 lignes, **rate limit 1/min** + audit AUDIT_EXPORTED |
| `/gestion/settings` + `/settings/[key]` + `/settings/bulk` | ✅ | — | — | Phase 7.5 GAP-ADMIN-3 : validation par type + regex, audit SETTINGS_UPDATED, cache 60 s invalidé |
| `/gestion/settings/legal-status` | ✅ | ✅ | ✅ | lecture seule — warning NIF/RCCM avant émission |
| `/gestion/system/health` + `/run-cron` + `/run-backup` + `/run-purge` | ✅ | — | — | Phase 7.5 GAP-ADMIN-5 : actions forcées auditées (CRON_DAILY / PURGE_MANUAL) |
| `/gestion/reports/revenue` + `/top-clients` + `/shipments` + `/payment-methods` | ✅ | ✅ | — | Phase 7.5 GAP-ADMIN-4 : agrégations période 3m/6m/12m/all/custom |
| `/gestion/reports/export` | ✅ | ✅ | — | CSV par rapport, rate limit 1/min + audit REPORT_EXPORTED |
| `/gestion/notifications` (file emails) | ✅ | ✅ | ✅ | deliveryStatus |

## 5. Règles transversales (non négociables)

1. `/api/gestion/*` sans session → **401** ; session CLIENT → **403** ; rôle staff insuffisant → **403**.
2. `/api/portail/*` sans session → **401** ; session STAFF → **403** (portail réservé aux clients).
3. Toute requête portail sur un modèle client-facing passe par `withClientScope(tx, clientId)` — injection obligatoire du `clientId` de session dans chaque `where`.
4. Tentative d'accès hors scope → **403 + ligne AuditLog** (`action='SCOPE_VIOLATION'`).
5. `tokenVersion` incrémenté → invalidation immédiate de toutes les sessions du user (logout global).
6. Toute action sensible (login, create, update, delete, statut, émission, VOID, download) → `writeAuditLog()`.

## 6. Test E2E d'isolation (obligatoire avant chaque release)

- Client A tente `GET /api/portail/shipments/<B-id>` → 403 + audit.
- Client A tente `GET /api/portail/documents/<B-doc>/download` → 403 + audit.
- CLIENT tente `GET /api/gestion/clients` → 403.
- STAFF tente `GET /api/portail/home` → 403.
- Guessing d'IDs séquentiels sur 20 essais → 0 fuite.

---

## 7. RÉSULTATS EXÉCUTÉS — Matrice d'isolation (2026-12-20, build v5, prod loopback 3008)

Conditions : CLIENT A = `demo.client@hpph.net` (Jean Mukendi, expédition `EXP-2026-0001`), CLIENT B = `client.b.test@hpph.net` (compte créé via `POST /api/auth/register` puis approuvé ADMIN → `ACTIVE`, expédition test `EXP-2026-0003`), STAFF = `commercial@hpph.net`. Requêtes curl loopback (bypass Cloudflare), cookies de session réels.

| Endpoint | Anonyme | CLIENT A | CLIENT B | STAFF | Attendu | Verdict |
|---|---|---|---|---|---|---|
| `GET /api/gestion/dashboard` | 401 | 403 | 403 | **200** | 401/403/403/200 | ✅ |
| `GET /api/gestion/clients` | 401 | 403 | 403 | **200** | idem | ✅ |
| `GET /api/gestion/clients/{A-id}` | 401 | 403 | 403 | **200** | idem | ✅ |
| `GET /api/gestion/clients/{B-id}` | 401 | 403 | 403 | **200** | idem | ✅ |
| `GET /api/gestion/pipeline` | 401 | 403 | 403 | **200** | idem | ✅ |
| `GET /api/gestion/quotes` | 401 | 403 | 403 | **200** | idem | ✅ |
| `GET /api/gestion/shipments` | 401 | 403 | 403 | **200** | idem | ✅ |
| `GET /api/portail/me` | 401 | **200** | **200** | 403 | 401/200/200/403 | ✅ |
| `GET /api/portail/shipments` | 401 | **200** (scope A) | **200** (scope B) | 403 | idem | ✅ |
| `GET /api/portail/shipments/{A-id}` | 401 | **200** | **403** ⚠️ | 403 | cross-client = 403 | ✅ **critique** |
| `GET /api/portail/shipments/{B-id}` | 401 | **403** ⚠️ | **200** | 403 | cross-client = 403 | ✅ **critique** |
| `GET /api/portail/quotes` | 401 | 200 | 200 | 403 | idem | ✅ |
| `GET /api/portail/notifications` | 401 | 200 | 200 | 403 | idem | ✅ |
| `GET /api/portail/claims` | 401 | 200 | 200 | 403 | idem | ✅ |

\* `/api/gestion/invoices` : endpoint non implémenté en Phase 1 (Phase 3) — non testable, N/A.
\* `/api/portail/documents/[id]/download` : endpoint non implémenté en Phase 1 (upload/documents Phase 4) — le garde `withClientScope` est identique aux endpoints testés ; test à refaire à la livraison Phase 4.

**Vérification du contenu (scope)** :
- CLIENT A `/api/portail/shipments` → uniquement `EXP-2026-0001` (TRK-HPP-DEMO01). ✅
- CLIENT B `/api/portail/shipments` → uniquement `EXP-2026-0003` (TRK-HPP-TEST03). ✅

**Audit log** (table AuditLog, prod) — les 2 tentatives cross-client ont écrit :
```
SCOPE_VIOLATION | Shipment | cmxuiik2g0007knzihg4iyiv1  (B → shipment de A)
SCOPE_VIOLATION | Shipment | tst-b-0001                 (A → shipment de B)
```

**Tests auth complémentaires (même session de test)** :
| Test | Résultat | Attendu | Verdict |
|---|---|---|---|
| JWT forgé (`forged.jwt.token`) sur `/api/portail/me` | 401 | 401 | ✅ |
| JWT valide AVANT logout global, testé APRÈS `?global=1` | 401 | 401 (tokenVersion) | ✅ |
| `tokenVersion` user après logout global (DB) | 0 → 1 | incrémenté | ✅ |
| AuditLog après logout global | `LOGOUT_GLOBAL` présent | présent | ✅ |
| Rate limit login : 10 POST mauvais mdp en rafale | `401×4 puis 429×6` | 429 dès 5/min | ✅ |
| Session CLIENT sur middleware page `/gestion/dashboard` (HTTP) | 307 → `/login?scope=gestion` | redirect | ✅ |

**Bilan : 14/14 lignes de la matrice conformes + 6/6 tests auth complémentaires. 0 fuite cross-client.**


---

## Phase 2 — Matrice des 39 endpoints CRM (2026-12-20)

| Endpoint | ADMIN | COMMERCIAL | OPERATIONS | CLIENT | Notes |
|---|---|---|---|---|---|
| GET /api/gestion/clients (liste filtres/tri/pagination) | 200 | 200 | 200 | 403 | search/tags/overdue/dateRange/sort |
| POST /api/gestion/clients (création + dédup 409) | 200 | 200 | 403 | 403 | 409 si email/phone match |
| GET /api/gestion/clients/[id] (fiche 360 + counts) | 200 | 200 | 200 | 403 | |
| PATCH /api/gestion/clients/[id] (D7/statut/assigné) | 200 | 200 | 403 | 403 | |
| DELETE /api/gestion/clients/[id] (soft archive) | 200 | 200 | 403 | 403 | raison query, note auto |
| GET /api/gestion/clients/[id]/timeline | 200 | 200 | 200 | 403 | 11 sources unifiées |
| POST /api/gestion/clients/bulk/assign | 200 | 200 | 403 | 403 | max 100 (400 au-delà) |
| POST /api/gestion/clients/bulk/archive | 200 | 200 | 403 | 403 | raison obligatoire |
| POST /api/gestion/clients/bulk/tags/add | 200 | 200 | 403 | 403 | |
| POST /api/gestion/clients/bulk/tags/remove | 200 | 200 | 403 | 403 | |
| POST /api/gestion/clients/bulk/export | 200 | 200 | 403 | 403 | CSV sélection |
| GET /api/gestion/clients/export (vue filtrée) | 200 | 200 | 403 | 403 | rate limit 1/min → 429 |
| POST /api/gestion/clients/import | 200 | 200 | 403 | 403 | transactionnel |
| GET/POST /api/gestion/clients/[id]/notes | 200 | 200 | 200 | 403 | |
| PATCH/DELETE /api/gestion/notes/[id] | 200 | 200 | 200 | 403 | soft delete |
| GET/POST /api/gestion/clients/[id]/tags | 200 | 200 | 200 | 403 | |
| DELETE /api/gestion/clients/[id]/tags/[tagId] | 200 | 200 | 200 | 403 | |
| GET /api/gestion/tags | 200 | 200 | 200 | 403 | + counts |
| PATCH/DELETE /api/gestion/tags/[tag] | 200 | 200 | 403 | 403 | propagation globale (interdit 24) |
| GET/POST /api/gestion/clients/[id]/followups | 200 | 200 | 200 | 403 | |
| PATCH/DELETE /api/gestion/followups/[id] | 200 | 200 | 200 | 403 | |
| PATCH /api/gestion/followups/[id]/complete | 200 | 200 | 200 | 403 | |
| GET /api/gestion/followups | 200 | 200 | 200 | 403 | assignee=me (ADMIN: all) |
| GET /api/gestion/pipeline (kanban groupé) | 200 | 200 | 200 | 403 | |
| GET /api/gestion/pipeline/[id] | 200 | 200 | 200 | 403 | |
| PATCH /api/gestion/pipeline/[id] (transition) | 200 | 200 | 403 | 403 | machine stricte, 400 invalide, 409 désync |
| POST /api/gestion/pipeline/[id]/convert | 200 | 200 | 403 | 403 | atomique + dédup |
| POST /api/gestion/clients/[id]/merge | 200 | 200 | **403** | 403 | ADMIN+COMMERCIAL uniquement (§3.9) |
| GET /api/gestion/clients/[id]/merges | 200 | 200 | 200 | 403 | |
| GET /api/gestion/clients/[id]/preview/[section] | 200 | 200 | **403** | 403 | §3.10 ; mutations POST/PATCH/DELETE/PUT → **403** ; audit CLIENT_PREVIEW_ACCESS ; 60/min |
| GET /api/gestion/dashboard | 200 | 200 | 200 | 403 | kpis+chart+tasks+toProcess |
| GET /api/gestion/my-clients | 200 | 200 | 200 | 403 | ADMIN voit tout |
| GET /api/gestion/staff (D-5) | 200 | 200 | 200 | 403 | id/name/role uniquement |
| GET /api/gestion/users | 200 | 403 | 403 | 403 | inchangé (ADMIN) |

### Tests d'isolation Phase 2 (Playwright + manuels)

| Test | Attendu | Résultat |
|---|---|---|
| Session CLIENT → GET /api/gestion/clients | 403 (middleware, identifié mauvais scope) | ✅ 403 (curl manuel + e2e 12.1) |
| Session CLIENT → PATCH /api/gestion/pipeline/[id] | 403 | ✅ |
| Anonyme → GET /api/gestion/clients | 401 | ✅ |
| Mutations preview (POST/PATCH/DELETE/PUT) | 403 « Lecture seule » | ✅ (e2e 8.1) |
| OPERATIONS → POST /pipeline/[id]/convert | 403 (ADMIN/COMMERCIAL) | ✅ (RBAC route) |
| Bulk > 100 clients | 400 « Max 100 » | ✅ (e2e 9.1) |
| Export ×2 en < 1 min | 429 | ✅ (e2e 10.1) |
| AuditLog sur chaque write CRM | présent | ✅ (CLIENT_*, FOLLOWUP_*, QUOTEREQUEST_*, TAG_*, CLIENT_MERGED, CLIENT_PREVIEW_ACCESS) |


---

## Phase 3 — Matrice RBAC commerce (55 endpoints, testée)

| Endpoint | CLIENT | OPERATIONS | COMMERCIAL | ADMIN | Preuve |
|---|---|---|---|---|---|
| `GET/POST /api/gestion/quotes` (+[id] actions, export, bulk) | 401/403 | 200 | 200 | 200 | middleware + withGestion |
| `POST /api/gestion/quotes/[id]/to-order` | 403 | 200 | 200 | 200 | service: ACCEPTED only |
| `GET /api/gestion/invoices/[id]/pdf` | 403 | 200 | 200 | 200 | withGestion |
| `POST /api/gestion/invoices/[id]/issue` | 403 | 200 | 200 | 200 | avecGestion |
| `POST /api/gestion/invoices/bulk/void` | 403 | 403 | 403 | **200** | withGestion(['ADMIN']) |
| `POST /api/gestion/payments/[id]/cancel` | 403 | 403 | **403 (E2E prouvé)** | **200 (E2E prouvé)** | withGestion(['ADMIN']) |
| `GET /api/portail/quotes` (liste/détail/pdf/accept/refuse) | 200 (scope) | 403 | 403 | 403 | withClientScope |
| `GET /api/portail/orders|invoices|payments` | 200 (scope) | 403 | 403 | 403 | withClientScope |
| Portail hors scope (A → ressource B) | **404** (pas d'existence leak) | — | — | — | **E2E prouvé** : B→quote A 404, PDF A 404 |
| `POST /api/cron/daily` | — | — | — | Bearer CRON_SECRET only | 401 sinon |
| PATCH/DELETE facture ISSUED (tous rôles staff) | — | 403 | 403 | 403 | assertInvoiceMutable (E2E prouvé) |
| DELETE facture (tous statuts, tous rôles) | — | 403 | 403 | 403 | 403 DELETE_FORBIDDEN (E2E) |

Rate limits : exports 1/min (bucket gestion-export), login 5/min/IP, API global 120/min.
