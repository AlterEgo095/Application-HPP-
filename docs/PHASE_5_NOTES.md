# PHASE 5 NOTES — Portail client complet

> Généré le 2026-12-20 (17:30–18:40 UTC). Référentiel : PROMPT Phase 5 §3.
> WebAuthn (biométrie) : **reporté** (besoin device réel + validation direction — cf. fin de doc).

---

## ✅ Livré

### 5.1 Schéma (migration additive, backup préalable)
| Modèle | Ajouts |
|---|---|
| `Claim` | type (DAMAGE/DELAY/LOST/WRONG_ITEM/BILLING/OTHER), invoiceId, resolvedAt, resolvedBy + index status/clientId/shipmentId |
| `MessageThread` | claimId (thread lié réclamation), unreadByClient, unreadByStaff, archived, createdBy + index clientId/lastMessageAt/claimId |

### 5.2 Services
- **hpp-claim-service.ts** : `CLAIM_TRANSITIONS` (OPEN→IN_REVIEW|RESOLVED|REJECTED ; IN_REVIEW→…|OPEN ; RESOLVED/REJECTED/CLOSED terminaux), `createClaim` (numérotation REC transactionnelle + **thread de messages rattaché automatiquement** + ownership shipment/invoice 403 + audit + notifications croisées client↔staff), `transitionClaim` (résolution obligatoire pour RESOLVED/REJECTED, resolvedAt/By, message de traçabilité dans le thread, notification client).
- **hpp-message-service.ts** : threads client↔staff, `postMessage` (unread counters du camp opposé, marquage à-jour de l'expéditeur, tronque à 2000, audit MESSAGE_SEND, notification au camp opposé), `getThreadForAccess` (isolation par clientId — null si hors périmètre), `markThreadRead`, listes portail/staff.
- **hpp-sse.ts** : `sseStream` (polling 2 s, heartbeat, abort propre, max 5 min + reconnexion auto) + `sseResponse` (headers no-cache, X-Accel-Buffering no).

### 5.3 API (~18 endpoints)
| Réclamations | Messages | Profil / Notifications |
|---|---|---|
| GET/POST `/api/portail/claims` (type + shipment ownership) | GET/POST `/api/portail/messages` | GET `/api/portail/profile` (compte + **sessions actives**) |
| GET `/api/portail/claims/[id]` (+ messages, 403+audit hors scope) | GET/POST `/api/portail/messages/[threadId]` | POST `/api/portail/profile/password` (ancien requis, **tokenVersion++ + revoke all**) |
| POST `/api/portail/claims/[id]/message` | **GET `/api/portail/messages/[threadId]/stream`** (SSE, auth cookie) | POST `/api/portail/profile/logout-all` |
| GET `/api/gestion/claims` (filtres statut/client) | GET `/api/gestion/messages` | DELETE `/api/portail/profile/sessions/[id]` (ownership strict) |
| GET `/api/gestion/claims/[id]` | GET/POST/PATCH `/api/gestion/messages/[threadId]` (répondre, archiver) | GET/PATCH `/api/gestion/notifications` (staff) |
| POST `.../resolve` · `.../reject` · `.../message` | **GET `/api/gestion/messages/[threadId]/stream`** (SSE staff) | |

### 5.4 UI
**Portail** :
- `claims` (liste) + `claims/new` (6 types, colis lié) + `claims/[id]` (détail + **chat SSE temps réel**, bulles client/staff, indicateur ● temps réel)
- `messages` (threads + badges non-lus) + `messages/new` + `messages/[threadId]` (**chat temps réel**, auto-scroll, composer sticky)
- `profile` enrichi : changement mot de passe (BottomSheet, avertit déconnexion globale), **sessions actives révocables**, logout-all, logout simple
- Nav : Messages en onglet direct ; polling notifications 30 s (fallback simple §3.4)

**Gestion** :
- `claims` (filtres statut) + `claims/[id]` (résoudre/rejeter BottomSheet + conversation)
- `messages` (tous clients, badges) + `messages/[threadId]` (SSE + archiver)
- Menu « Plus » : Réclamations + Messages ajoutés

---

## 🧪 Tests

### Vitest — 19 fichiers, **311/311** (0 régression)
- `claims-messages.test.ts` (16) : machine à états + terminaux, création REC + thread rattaché + audit + notifications, shipment d'un autre client → 403, résolution sans texte → 400, RESOLVED → resolvedAt/By + message traçabilité + notification client, unread counters bidirectionnels, markThreadRead, isolation getThreadForAccess (B→null), listes scoped, tronque 2000 chars.
- `profile-security.test.ts` (7) : bcrypt verify ancien, tokenVersion++ → ancien JWT 401, refresh révoqués, logout-all, révocation unique ownership.

### E2E dev local (sessions réelles) — **9/9**
1. Client crée réclamation → `REC-2026-0001` (DAMAGE/OPEN) ✅
2. Staff répond dans le thread ✅
3. Staff résout → RESOLVED + notification client ✅
4. Client B → claim de A → **403** ✅
5. Thread messages + staff reply + **SSE : message reçu temps réel (~2 s)** ✅
6. Client B → thread A REST + SSE → **403 / 403** ✅
7. Sessions actives listées ✅
8. Changement mot de passe → ancienne session **401** → re-login OK ✅
9. Logout-all → **401** ✅

## 📊 Métriques
- Tarball prod : 58.7 MB (sha256 `f7e30651…d359c88`), 48 pages statiques, TS strict OK.
- SSE : délai réel < 3 s (poll interne 2 s), reconnexion auto 3 s/10 s/30 s, max 5 min/stream.
- Bundle : jsQR en chunk dynamique séparé (hors chemin critique).

## 🔒 Sécurité (vérifiée E2E)
- Isolation réclamations + threads : ✅ (403 + audit SCOPE_VIOLATION)
- SSE auth par **cookie session uniquement** (aucun token en query) : ✅
- Password change → tokenVersion++ + revoke all : ✅
- withClientScope sur tous les endpoints portail : ✅
- Audit : CREATE/STATUS/MESSAGE_SEND/LOGOUT_ALL/PASSWORD_CHANGE/SESSION_REVOKE/PASSWORD_CHANGE_FAILED

## 🔒 Scellé QR
- `pm2 hpp-qr` : **0 restart** · sha256 DB : `20232949…16a3f6f3` inchangé · qr.hpph.net 200

## 🚀 Déploiement prod (18:35 UTC)
1. Backup `custom-pre-phase5-*.db` → migration additive (9 colonnes + 6 index) → vérifiée
2. Tarball sha256 vérifié → swap standalone (`standalone-phase5-bak-20261220-183536`) → `pm2 restart hpp-app` → online
3. Smoke : login 200, APIs 401 sans session, quote-request 200 + réf distincte (HPP-2026-0007, purgée + audit), hpph.net 200, qr.hpph.net 200

## ⏳ Reportés (validation direction)
- **WebAuthn / biométrie** (register/login/credential) — nécessite devices réels iPhone/Android ; structure User.prêt (ajout modèle `WebAuthnCredential` + endpoints en Phase 6/7)
- Notifications SSE global (cloche push) — polling 30 s livré (fallback simple autorisé par la spec)
- Pièces jointes dans les messages (même pipeline documents) — Phase 7
