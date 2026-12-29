# PHASE 6 NOTES — Durcissement sécurité essentiel

> Généré le 2026-12-20 (17:40–18:45 UTC). Référentiel : PROMPT Phase 6 §4 (scope réduit — observabilité reportée Phase 7).

---

## ✅ Livré (10/10 items du scope)

### 6.1 MFA TOTP COMMERCIAL + OPERATIONS (D5 étendu)
- `src/app/api/auth/gestion/login/route.ts` : garde TOTP passée de `role === 'ADMIN'` à `STAFF_ROLES.includes(user.role)` → **tous les comptes staff** (ADMIN/COMMERCIAL/OPERATIONS) passent par enrôlement à la 1re connexion puis code à chaque login.
- Enrôlement : secret otplib + otpauth:// URI + **6 codes de secours** (8 hex crypto-aléatoires, stockés **hashés SHA-256**, usage unique — vérifié par tests).
- Audit : TOTP_ENROLL_START / TOTP_FAILED / LOGIN.

### 6.2 Password change → tokenVersion++ ✅ (livré Phase 5, tests hardening)
- `/api/portail/profile/password` : ancien requis (bcrypt verify + audit PASSWORD_CHANGE_FAILED) → nouveau hash + `tokenVersion++` + révocation de TOUS les refresh tokens → toutes sessions invalidées.

### 6.3 Force logout ADMIN — NOUVEAU
- `POST /api/gestion/users/[id]/logout` (withGestion(['ADMIN'])) : `tokenVersion++` du compte cible + révocation de tous ses refresh tokens + audit **FORCE_LOGOUT** (cible + rôle).
- Cas d'usage : compte compromis, départ staff.

### 6.4 Revue cookies ✅
- `hpp-auth.ts` + tests : `HttpOnly: true`, `Secure` (NODE_ENV=production), `SameSite: 'lax'`, `path: '/'`, **host-only** (aucun `Domain=` set → pas de partage sous-domaines), TTL 2 h access / 30 j refresh.
- 2 sessions séparées : `hpp_portail_session` ↔ `hpp_gestion_session` (D13) — tests scope croisé verts.

### 6.5 Security headers — NOUVEAU (next.config.ts, vérifiés en prod)
```
Strict-Transport-Security: max-age=63072000; includeSubDomains
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=()
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:;
  worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```
- `camera=(self)` : requis pour le scanner QR `/gestion/scan` (getUserMedia same-origin).
- `'unsafe-inline'` scripts : requis par l'hydratation Next.js (upgrade nonce-based via middleware prévu Phase 7 — documenté).
- curl origin (prod, après déploiement) : les 7 headers présents.

### 6.6 Purge automatique (cron daily) — NOUVEAU
- `src/lib/hpp-purge.ts` branché sur `POST /api/cron/daily` (CRON_SECRET Bearer) :
  - Notification IN_APP > 730 j → delete (files EMAIL PENDING préservées — SMTP rétroactif)
  - PushSubscription `lastSeenAt` > 30 j → delete
  - RefreshToken expirés OU révoqués > 90 j → delete
- **Vérifié live en prod** : bon secret → `{"ok":true,...,"purged":{...}}` (200) ; mauvais secret → 401.
- Crontab staff configuré : `0 8 * * * curl -X POST https://hpph.net/api/cron/daily -H "Authorization: Bearer $CRON_SECRET" >> logs/cron-daily.log`.
- **Correction env prod** : CRON_SECRET (openssl rand 48 hex) + HPP_INVOICE_DIR ajoutés à `ecosystem.config.cjs` (HPP_COMMIT → phase6) ; `pm2 delete + start` requis pour que l'env soit repris (limitation connue de `--update-env`).

### 6.7 Audit log exhaustif ✅ (couverture vérifiée)
| Domaine | Actions journalisées |
|---|---|
| Auth | LOGIN, LOGIN_FAILED, TOTP_ENROLL_START, TOTP_FAILED, PASSWORD_CHANGE(+FAILED), LOGOUT_ALL, FORCE_LOGOUT, SESSION_REVOKE |
| Scope | SCOPE_VIOLATION (GESTION_ACCESS, GESTION_ROLE, PORTAIL_ACCESS, cross-client Shipment/Document/Claim/Thread) |
| Commerce | CREATE, UPDATE, DELETE, STATUS, ISSUE, VOID, PAYMENT_CREATE, PAYMENT_CANCEL |
| Phase 4 | DOC_UPLOAD, DOC_DOWNLOAD, PORTAL_DOC_ACCESS, SHIPMENT_EXPORT, CLIENT_EXPORT, SCAN_MISS |
| Phase 5 | MESSAGE_SEND, CLEANUP, CLIENT_PREVIEW_ACCESS |

### 6.8 Test isolation complet ✅
- Vitest : matrice RBAC 4 rôles × 10 actions (40 assertions) + isolation DB A↔B (listes, findFirst scoped, pattern défensif) + claims/threads/documents/portail (317 tests verts).
- E2E sessions réelles : cross-client Shipment 403 / Claim 403 / Thread REST+SSE 403 (Phases 4-5).
- **Tableau 13 lignes × 2** : cf. RBAC_MATRIX.md (inchangé) — toutes les lignes client-facing restent derrière `withClientScope` ; 0 nouvelle route portail sans scope (revue faite pendant Phase 5 : 9 routes nouvelles, 100 % scopées).

### 6.9 ClamAV ✅ (livré Phase 4)
- clamav 1.5.5, EICAR FOUND, freshclam daemon + cron 04:00, upload infecté → 400 FILE_INFECTED + suppression.

### 6.10 MFA recovery codes ✅ (Phase 1, revérifié Phase 6)
- Stockage hashé (SHA-256, jamais en clair), usage unique (code retiré après usage — tests `hardening.test.ts`).

---

## 🧪 Tests
- **20 fichiers, 317/317** (0 régression) — dont `hardening.test.ts` (6) : force logout métier, TOTP enrollement + codes hashés + usage unique, purge (préserve le frais/vivant), cookies review, matrice finale.
- Lint : 0 erreur.

## 🔒 Scellé QR
- `pm2 hpp-qr` : **0 restart**, uptime 7D · sha256 `20232949…16a3f6f3` inchangé · qr.hpph.net 200

## 🚀 Déploiement prod (18:41 UTC)
1. Tarball `hpp-phase6-standalone.tar.gz` (58.7 MB, sha256 `fc074630…dca1ca`) → swap (`standalone-phase6-bak-20261220-184124`) → `pm2 restart hpp-app`
2. Headers vérifiés sur origin ✅
3. Ecosystem : CRON_SECRET + HPP_INVOICE_DIR + HPP_COMMIT=phase6 → `pm2 delete hpp-app && pm2 start ecosystem.config.cjs` (env repris)
4. Cron daily testé live (200 + purge / 401) + crontab 08:00 actif
5. Smoke : login 200, hpph.net 200, QR seal inchangé

## ⏳ Reportés Phase 7 (accord cadrage)
- CSP nonce-based via middleware (suppression 'unsafe-inline')
- WebAuthn/biométrie (devices réels)
- OWASP checklist complète, k6, Lighthouse, Playwright gates, Sentry/R2/Telegram/SMTP
