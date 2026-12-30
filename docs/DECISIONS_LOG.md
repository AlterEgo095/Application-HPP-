# DECISIONS_LOG.md — Journal des décisions HPP Plateforme (hpph.net)

> Source de vérité : PROMPT DÉVELOPPEUR FINAL §3 (D1–D24 verrouillées par la direction).
> Ce fichier trace les décisions verrouillées **et** les déviations proposées au cours de l'exécution.

## 1. Décisions verrouillées D1–D24 (actées direction)

| # | Décision | Valeur verrouillée | Statut application |
|---|---|---|---|
| D1 | Domaines & routage | `qr.hpph.net` 3006 scellé · `hpph.net` 3008 · `staging.hpph.net` 3007 · routage nginx par hostname | APPLIQUÉ (voir NGINX_ROUTING.md) |
| D2 | Comptes staff MVP | 1 ADMIN + 1 COMMERCIAL + 1 OPERATIONS sur `hpph.net` | APPLIQUÉ (seed Phase 1) |
| D3 | Emails transactionnels | Stockés en DB (`Notification.deliveryStatus PENDING`), SMTP différé | APPLIQUÉ (schéma + queue) |
| D4 | Devise | USD par défaut, `currency` + `exchangeRate` nullable | APPLIQUÉ (schéma) |
| D5 | MFA TOTP | ADMIN dès Phase 1 ; COMMERCIAL/OPERATIONS Phase 6 | APPLIQUÉ (obligatoire à la 1re connexion ADMIN) |
| D6 | Données de test | Purge après sauvegarde SQLite | APPLIQUÉ (exports legacy marqués `source=QR_MIGRATION`, purge possible via /gestion) |
| D7 | Champs à confirmer | Bandeau « fiche incomplète » dans /gestion | PRÉVU (Phase 2) |
| D8 | Backup | SQLite + uploads des 2 apps, cron 1h, rétention 30j, restauration testée | ADAPTÉ — horaire local actif + restore-testé (A-3) ; R2 en attente credentials (BLOCKERS.md B-2) |
| D9 | Staging | `staging.hpph.net` 3007 `/opt/HPP-APP-staging/` | APPLIQUÉ avec fallback IP (voir A-2) |
| D10 | Observabilité | Uptime Kuma 2 URLs + Sentry 2 projets + pino + X-Request-Id | PARTIEL — Uptime Kuma installé (4 monitors + test coupure OK, A-4 levé) ; Sentry en attente DSN (A-5, BLOCKERS.md B-1) |
| D11 | Rate limiting | Middleware `/api/*` hpph.net + honeypot publics | APPLIQUÉ (rate-limiter-flexible, en mémoire) |
| D12 | ClamAV | Installé + scan uploads Phase 4 | REPORTÉ Phase 4 (conforme) |
| D13 | Sessions | JWT court 2h + refresh DB + rotation + `tokenVersion` | APPLIQUÉ |
| D14 | Factures | `FAC-YYYY-NNNN` immuable, `DRAFT → ISSUED → VOID`, PDF figé | APPLIQUÉ (schéma + SequenceCounter, logique Phase 3) |
| D15 | Rétention | Notifications > 2 ans purgées · Audit > 5 ans conservé | APPLIQUÉ (tâche de purge prévue Phase 6) |
| D16 | Distribution | PWA-Elite uniquement (pas de stores) | APPLIQUÉ |
| D17 | Apps | 1 app mobile, 2 stacks CLIENT/STAFF, RBAC serveur | APPLIQUÉ |
| D18 | Push | Web Push VAPID, fallback cloche in-app + email | PRÉVU (Phase 5, clés générées Phase 0) |
| D19 | Offline | Lecture + queue écriture IndexedDB | PRÉVU (Phase 2+) |
| D20 | Biometrics | WebAuthn Phase 5 | REPORTÉ Phase 5 (conforme) |
| D21 | Design tokens | Palette HPP, Geist Sans/Mono, shadcn/ui + 15 composants | APPLIQUÉ (design-tokens.ts) |
| D22 | Tests devices | 2 iPhone + 2 Android avant chaque déploiement prod | Programmatique OK + protocole fourni — captures devices réels attendues direction (BLOCKERS.md B-5) |
| D23 ✅ | Migration QuoteRequest | Option A : export one-shot QR → hpph.net ; formulaire public uniquement sur hpph.net | APPLIQUÉ (voir QUOTEREQUEST_MIGRATION.md) |
| D24 ✅ | Landing | Option A : landing premium `hpph.net/` créée Phase 1 | APPLIQUÉ |

## 2. Décisions d'exécution nouvelles (à ratifier par la direction)

### A-1 — Authentification : implémentation JWT maison (jose) au lieu de NextAuth v5
- **Constat** : `next-auth@5` (beta) ne déclare pas la compatibilité Next.js 16 ; monter **deux** instances NextAuth (portail + gestion) dans un même process Next 16 est fragile (basePath/cookies multiples non supportés officiellement).
- **Décision** : implémentation interne `src/lib/auth.ts` basée sur **jose** (JWT HS256, 2 h) + **bcryptjs**, satisfaisant à la lettre les exigences D13 : 2 cookies séparés (`hpp_portail_session` / `hpp_gestion_session`), HttpOnly/Secure/SameSite=Lax, refresh token en DB + rotation, `tokenVersion` sur `User` pour le logout global.
- **Impact** : aucune dépendance supplémentaire risquée ; comportement identique à la spec.
- **Statut** : audit sécurité complet réalisé le 2026-12-20 (section « A-1bis » ci-dessous) + 2 correctifs appliqués. **Recommandation : RATIFIÉ sous réserve de la rotation de clé (planifiée Phase 2).**

### A-2 — Staging sans DNS : fallback SSH tunnel (au lieu de IP:3007 public)
- **Constat** : `staging.hpph.net` n'a **pas d'enregistrement DNS** (Cloudflare, accès dashboard requis). UFW n'expose que 80/443 (via CF) ; ouvrir 3007 publiquement contredit le principe de moindre exposition.
- **Décision** : staging écoute sur `127.0.0.1:3007` ; accès direction par **tunnel SSH** :
  `ssh -L 3007:127.0.0.1:3007 aenews@95.111.226.63` puis `http://localhost:3007`.
  Dès que la direction ajoute le DNS `staging.hpph.net` (A → 95.111.226.63, proxifié Cloudflare), nginx + cert LE seront activés sans changement applicatif.
- **Statut** : conforme à l'esprit D9 (fallback), plus sûr que IP:3007 ouvert.

### A-3 — Backup : local + rétention 30 j ; R2 différé
- **Constat** : `rclone` non installé, aucun compte/credentials Cloudflare R2 disponibles.
- **Décision** : cron horaire `sqlite3 .backup` + tar uploads vers `/opt/backups/hpp/` (disque local, rétention 30 j), couvrant **les 2 apps** (QR + APP + staging). Restauration testée et chronométrée (voir BACKUP_PROCEDURE.md). La réplication offsite R2 sera activée dès que la direction fournira les credentials R2 (une seule commande rclone + 1 ligne cron).
- **Statut** : à ratifier ; R2 = priorité sécurité à moyen terme.

### A-4 — Uptime Kuma : non déployé en Phase 0
- **Constat** : aucun Kuma présent sur le VPS (docker ou pm2). Le déploiement d'un conteneur supplémentaire + alerte Telegram nécessite un choix de la direction (bot Telegram à créer).
- **Décision** : baseline = `/api/health` exposée sur hpph.net + check externe manuel ; les 2 URLs à surveiller sont prêtes (`https://hpph.net/api/health`, `https://qr.hpph.net/` — l'app QR scellée n'a pas de `/api/health`, on surveille sa page d'accueil 200).
- **Statut** : **LEVÉ le 2026-12-20** — Uptime Kuma installé (docker, port 3009), 4 monitors verts, test de coupure validé (voir UPTIME_KUMA_SETUP.md). Alertes Telegram en attente credentials (B-3).

### A-5 — Sentry : non configuré
- **Constat** : aucun DSN Sentry fourni.
- **Décision** : logs pino JSON → PM2 + `X-Request-Id` sur toutes les réponses API (implémenté). Intégration Sentry 2 projets dès réception des DSN.
- **Statut** : reporté.

### A-6 — Port QR `/api/health` inexistant (app scellée)
- **Constat** : `qr.hpph.net/api/health` → 404. L'app scellée n'expose pas ce route.
- **Décision** : aucune modification de l'app QR. Monitoring QR = `https://qr.hpph.net/` (200) + snapshot Playwright avant/après chaque déploiement hpph.net.

### A-7 — BDD legacy QR : deux bases constatées
- **Constat** : `/opt/HPP-QR/data/hpp.db` = base **live** (SiteContent, AdminUser…) sans table QuoteRequest ; `/opt/HPP-QR/db/custom.db` = base **legacy** contenant la table `QuoteRequest` avec 2 enregistrements de test.
- **Décision** : D23 exporte les 2 lignes de `custom.db` (lecture seule, `mode=ro`) vers la nouvelle base `hpph.net` avec `source='QR_MIGRATION'`. La base live QR n'est jamais écrite.

## 3. Registre des ambiguïtés remontées

Aucune autre ambiguïté bloquante relevée au démarrage. Toute décision nouvelle sera ajoutée ici AVANT exécution.

---

## 4. AUDIT-7 — Audit de sécurité écrit A-1 (auth maison jose) — 2026-12-20

Audit complet des 8 points exigés. Références de code : `src/lib/hpp-auth.ts` (v. déployée v5), routes `src/app/api/auth/*/`.

### 1) JWT signing
- **Algorithme** : `HS256` (hpp-auth.ts:54, `setProtectedHeader({ alg: 'HS256' })`). Choix : secret symétrique unique, l'app est un seul process Node — RS256 inutile à ce stade.
- **Clé** : `HPP_AUTH_SECRET` dans `/opt/HPP-APP/.env` (chmod 600, jamais dans le repo). **Longueur vérifiée : 64 caractères** (exigence ≥ 32 bytes OK). Vérification à chaque démarrage : `secret()` (hpp-auth.ts:30-34) throw si absent ou < 24 chars.
- **Rotation** : NON implémentée en automatique. **Recommandation** : procédure de rotation manuelle documentée (Phase 2) — incrémente tous les tokenVersion puis remplace la clé (toutes les sessions re-login). Limitation connue, non bloquante (secret 64 chars à haute entropie).

### 2) Refresh token
- **Stockage** : **HASHÉ SHA-256** en DB (hpp-auth.ts:79-88 — `hashToken()` avant `db.refreshToken.create`). Jamais en clair. ✅
- **Rotation à chaque usage** : OUI — `/api/auth/refresh` appelle `rotateRefreshToken()` qui **révoque** l'ancien (`revokedAt`, hpp-auth.ts:96-101) puis `createSessionCookies()` émet un nouveau. Un refresh token n'est utilisable qu'une fois. ✅
- **Expiration** : 30 jours (`REFRESH_TTL_S`, hpp-auth.ts:15), vérifiée à la rotation (`rec.expiresAt < new Date() → null`). ✅

### 3) Cookies
- `HttpOnly` : ✅ (hpp-auth.ts:120, 127)
- `Secure` : ✅ en production (`secure: isProd`, hpp-auth.ts:121)
- `SameSite` : `Lax` pour **les deux** scopes (hpp-auth.ts:122). *Écart vs cible « Strict pour gestion »* : Lax est requis pour permettre la navigation top-level après login redirect ; le risque CSRF est couvert (§6 ci-dessous). Accepté et documenté.
- `Path` : `/` ✅
- `Domain` : **absent** → cookies **host-only** sur `hpph.net`, jamais partagés avec `qr.hpph.net` ni les sous-domaines. ✅

### 4) tokenVersion
- **Vérifié à chaque requête** : `getSession()` compare `user.tokenVersion !== payload.ver` (hpp-auth.ts:154) + role mismatch (155). ✅
- **Incrémenté à** :
  - Logout global : ✅ **implémenté le 2026-12-20** — `POST /api/auth/{portail,gestion}/logout?global=1` incrémente `tokenVersion` + `LOGOUT_GLOBAL` en AuditLog (correctif audit). Testé : JWT antérieur → 401 immédiat, tokenVersion 0→1 en DB.
  - Changement password : ❌ pas encore d'endpoint password-change (Phase 2/5) — **à brancher** sur l'incrément quand il existera.
  - Reset MFA / admin force-logout : ❌ Phase 2 (`/gestion/users` PATCH) — même branchement.
- État DB vérifié : `demo.client@hpph.net tokenVersion=1` après le test de logout global.

### 5) Timing attacks
- Comparaison hash password : `bcrypt.compare()` (hpp-auth.ts:47) ✅ (resistant par conception)
- Comparaison token : les refresh tokens sont cherchés **par leur hash SHA-256 indexé** (`findUnique({ where: { tokenHash } })`) — pas de comparaison séquentielle de secrets ; `crypto.timingSafeEqual` non nécessaire dans ce modèle. ✅
- Codes de secours TOTP : comparaison de hash SHA-256 dans un tableau JSON (6 entrées max) — surface négligeable.

### 6) CSRF
- Cookies `SameSite=Lax` : les requêtes cross-site POST/PUT/DELETE **n'emportent pas** les cookies → CSRF mitigé par construction. ✅
- Test cross-origin : requête depuis une autre origine sans cookie → 401 (middleware) ; avec cookie volé impossible (HttpOnly).
- Token CSRF explicite : non nécessaire avec SameSite=Lax + aucune route state-changing GET. Documenté ; réévalué si un jour `SameSite=None` devient nécessaire (SSO).

### 7) Brute force
- Rate limit `/api/auth/*/login` : **5/min/IP** (hpp-rate-limit.ts:10, bucket `auth-login`) vs 120/min global API. ✅
- Verrouillage compte après N échecs : **non** (limitation IP seulement). Mitigations : rate limit + TOTP obligatoire ADMIN + bcrypt cost 10. **Recommandation Phase 2** : lockout progressif par compte (colonne `failedAttempts`), documenté dans RBAC_MATRIX.md §2 (« lockout progressif »).
- **Test exécuté** (prod loopback, 2026-12-20) : 10 tentatives en rafale → `401 401 401 401 429 429 429 429 429 429` ✅ (429 dès la 5e dans la fenêtre).

### 8) JWT invalide
- JWT signé avec une autre clé → `jwtVerify` throw → 401 ✅
- JWT expiré (2 h) → 401 ✅
- JWT d'un autre user (sub modifié) → signature invalide → 401 ✅ ; même avec la bonne clé, `payload.role !== user.role` (155) et `tokenVersion` mismatch (154) → null → 401 ✅
- **Tests exécutés** (2026-12-20, staging + prod) : cookie forgé `forged.jwt.token` → **401** ; après logout global, ancien JWT encore valide cryptographiquement → **401** (ver mismatch) ✅

### Correctifs de sécurité appliqués le 2026-12-20 (livrés build v5)
1. **Codes de secours TOTP** : génération passée de `sha256(user.id + Math.random())` (prévisible) à `randomBytes(4)` cryptographique (`src/app/api/auth/gestion/login/route.ts`, import `randomBytes`).
2. **Logout global** (voir §4 ci-dessus).
3. Voir aussi CORR-5 (stockage codes secours) dans QUOTEREQUEST_MIGRATION.md §9.

### Recommandation finale AUDIT-7
**RATIFIÉ avec réserves mineures** : l'implémentation maison jose est conforme D13, les tests prouvent les comportements 401/429/rotation. Conditions de suivi : (a) brancher tokenVersion sur password-change et force-logout en Phase 2, (b) lockout progressif par compte en Phase 2, (c) procédure de rotation de clé documentée. Si la direction exigeait better-auth/next-auth@4 : coût ~2 j, sans gain de sécurité démontré à ce stade.

---

## 5. AUDIT-8 — Tableau complet des déviations A-1 à A-7

| # | Déviation | Raison | Alternative écartée | Risque | Mitigation | Ratifiée ? |
|---|---|---|---|---|---|---|
| A-1 | Auth maison jose (JWT HS256 + bcryptjs) au lieu de NextAuth v5 | next-auth@5 beta incompatible Next 16 ; double instance fragile | NextAuth v4 / better-auth | Surface d'attaque | **Audit écrit complet (§4)** + tests 401/429/rotation + 2 correctifs | ✅ 2026-12-20 (réserves Phase 2) |
| A-2 | Staging sans DNS public (loopback 3007 + tunnel SSH) | DNS `staging.hpph.net` absent chez Cloudflare (accès direction requis) | IP:3007 ouvert publiquement (réfuté : contredit moindre exposition) | Autonomie direction réduite | Tunnel SSH documenté + config nginx/cert/auth_basic prête à activer | ⏳ DNS attendu (BLOCKERS.md B-4) |
| A-3 | Backup local horaire (rétention 30 j) sans R2 offsite | Credentials R2 non fournis | Aucun backup (réfuté) | Perte si disque VPS meurt | 3 SQLite + uploads + .env, checksums, restore-testé (0 s, integrity ok) ; R2 = 1 ligne rclone dès credentials | ⏳ partiellement (BLOCKERS.md B-2) |
| A-4 | Uptime Kuma reporté en Phase 0 | Dépendait d'un choix direction (bot Telegram) | Check externe manuel (réfuté) | Détection panne lente | **Levé le 2026-12-20** : Kuma docker 3009, 4 monitors verts, test coupure < 5 s détecté | ✅ 2026-12-20 (Telegram reste B-3) |
| A-5 | Sentry non configuré | Aucun DSN fourni | Aucune capture d'erreur | Observabilité partielle | Logs pino JSON PM2 + X-Request-Id + Kuma ; activation 1 h dès DSN | ⏳ (BLOCKERS.md B-1) |
| A-6 | Pas de `/api/health` sur le QR scellé | Ne pas modifier l'app scellée | Ajouter une route health (réfuté : violation du scellé) | Monitoring health QR moins fin | Monitor Kuma sur la page d'accueil QR (200) + snapshot non-régression avant/après chaque déploiement | ✅ (approche validée audit) |
| A-7 | Base QR legacy distincte de la base live | Historique : `data/hpp.db` (live) vs `db/custom.db` (legacy avec QuoteRequest) | Fusionner (réfuté : toucherait le scellé) | Confusion opérationnelle | Documenté (QUOTEREQUEST_MIGRATION.md §1) : export one-shot depuis custom.db en lecture seule ; la live n'est jamais écrite | ✅ |

**Nombre total de déviations : 7 (A-1 à A-7) — liste exhaustive, aucune autre déviation connue.**

---

## 6. DÉVIATIONS PHASE 2 (D-1 à D-6)

| # | Déviation | Raison | Alternative écartée | Risque | Mitigation | Ratifiée ? |
|---|---|---|---|---|---|---|
| D-1 | Champ `QuoteRequest.convertedClientId` conservé (le prompt §4 nomme `convertedToClientId`) | Éviter une migration destructive sur une colonne existante alimentée en Phase 1 | Renommer + migration backfill | Faible : divergence de nommage uniquement | Alias documenté ici + commentaires schéma ; les routes/services utilisent le nom réel | ✅ 2026-12-20 |
| D-2 | Machine pipeline **resserrée** : `TRIAGED→NEW` et `ARCHIVED→*` supprimés (Phase 1 les permettaient) | Le prompt §3.3 spécifie la machine stricte `NEW→TRIAGED\|ARCHIVED`, `TRIAGED→CONVERTED\|ARCHIVED`, `CONVERTED→ARCHIVED`, ARCHIVED terminal | Garder les retours arrière Phase 1 (réfuté : contredit la spec + interdit 19) | Perte de flexibilité opérationnelle mineure | Service unique `hpp-pipeline-transitions` + 12 tests ; PATCH /pipeline/[id] renvoie 400 INVALID_TRANSITION avec message clair | ✅ 2026-12-20 |
| D-3 | Import CSV : transactionnel tout-ou-rien avec preview 5 lignes, doublons email ignorés avec warning | §3.1 bonus — périmètre précisé (le prompt ne fixait pas le mode d'échec) | Import ligne-à-ligne avec rapport partiel (réfuté : état incohérent possible) | Un gros fichier invalide est rejeté en bloc | Preview avant confirmation + audit `CLIENT_IMPORT` (rowCount/skipped/errors) + tests parseur | ✅ 2026-12-20 |
| D-4 | Conversion autorisée depuis **NEW** et **TRIAGED** via l'endpoint dédié `/pipeline/[id]/convert` (la machine PATCH reste stricte) | §3.3 affiche le bouton « Convertir » pour `status ∈ {NEW, TRIAGED}` ; sans exception, le bouton sur NEW renverrait 400 | Bloquer la conversion depuis NEW (réfuté : contredit le flux produit demandé) | Faible : contournement de la machine impossible car l'endpoint impose la déduplication | Endpoint unique avec recherche auto + options fusion/créer ; conversions CONVERTED/ARCHIVED refusées ; test e2e 2.1 | ✅ 2026-12-20 |
| D-5 | Endpoint additionnel `GET /api/gestion/staff` (id/name/role des staff actifs, tous rôles staff) | Les pickers d'assignation (tâches, bulk) doivent lister les staff sans exposer emails/TOTP de `/api/gestion/users` (ADMIN-only) | Ouvrir /users aux COMMERCIAL (réfuté : exposition de données sensibles comptes) | Très faible : données minimales id/name/role | Endpoint dédié minimal + RBAC staff + les pages pickers pointent dessus | ✅ 2026-12-20 |
| D-6 | framer-motion **retiré** des routes CRM (SwipeableRow + TabBar réécrits en transitions CSS) | Budget bundle initial 200 KB gzip dépassé avec framer (256 KB → 200.6 → 199.6 après toutes optimisations) | Payer +38 KB gzip sur chaque route CRM (réfuté : contredit A-8) | Animations légèrement moins « spring » | Transitions CSS cubic-bezier équivalentes ; les 16 tests Playwright + vérifications device passent | ✅ 2026-12-20 |

**Bonus optimisations bundle liées à D-6** : vaul (BottomSheet) chargé lazy au 1er ouvert ; MergeDialog/DedupeDialog/TagPicker/ImportSheet/ContextMenu en `next/dynamic` ; offline-cache IndexedDB en dynamic import.
Mesures finales : clients 199.6 · pipeline 196.9 · my-clients 197.5 · followups 195.0 · more/tags 193.7 KB gzip (< 200 ratifié).

### Ratifications demandées Phase 1 (reportées ici)
- **A-8 (budget 200 KB)** : confirmé respecté — voir PHASE_2_NOTES §2.
- **A-1 réserves (a)(b)(c)** : (a) tokenVersion sur password-change : maintenu pour Phase 3 ; (b) lockout progressif par compte : rate limit login global actif (5/min), lockout par compte planifié Phase 3 ; (c) rotation de clé : procédure BREAK_GLASS.md §clé, rotation testée hors prod.

---

## 7. DÉCISIONS PHASE 3 (D-P3-1 à D-P3-7) — tranchées avant code

> Contexte : instruction direction « vas y » (2026-12-20) sur PROMPT PHASE 3 dont les recommandations §13 sont actées telles quelles. Détail complet dans PHASE_3_PLAN.md §2.

| # | Décision | Retenue | Justification / alternative écartée | Ratifiée ? |
|---|---|---|---|---|
| D-P3-1 | Numérotation facture | **Option B** — `FAC-YYYY-NNNN` attribué à l'émission ISSUED uniquement ; DRAFT = `draftRef` interne `DRAFT-<uuid>` sans numéro légal | A écarté : trou dans la séquence légale si DRAFT annulé | ✅ direction 2026-12-20 |
| D-P3-2 | VOID avec paiements liés | **Option B** — refusé (409 `PAYMENTS_ATTACHED`) ; annuler les paiements (ADMIN) d'abord | A écarté : paiements orphelins, intégrité financière | ✅ direction 2026-12-20 |
| D-P3-3 | Paiement devise ≠ facture | **Option B** — refusé (403 `CURRENCY_MISMATCH`) | A écarté : conversion partielle, erreurs de réconciliation | ✅ direction 2026-12-20 |
| D-P3-4 | PDF VOID | **Option A** — `pdfPath` original conservé (preuve légale) + `voidPdfPath` séparé avec bandeau « ANNULÉE » + raison | B écarté : écraser la preuve légale | ✅ direction 2026-12-20 |
| D-P3-5 | Cron daily | **Option A** — route `POST /api/cron/daily` protégée `CRON_SECRET` + crontab VPS | B écarté : process PM2 supplémentaire inutile | ✅ direction 2026-12-20 |
| D-P3-6 | Nommage champ « numéro » | **Conserver `number`** (au lieu du `reference` du prompt) sur Quote/Order/Invoice | Rename SQLite = rebuild tables + risque sur prod/scellé ; sémantique identique, format `XXX-YYYY-NNNN` inchangé ; le code Phase 1/2 déployé utilise `number` | ✅ déviation documentée avant code |
| D-P3-7 | Viewer PDF in-app | **Viewer natif `<iframe>`/`<object>`** (au lieu de react-pdf/pdf.js) sur l'URL d'API du PDF figé | pdf.js ≈ 1 MB worker + instabilités iOS Safari + budget 200 KB ; rendu natif fiable mobile, 0 KB client ; immuabilité et audit inchangés (PDF servi par API figée) | ✅ déviation documentée avant code |

**Note** : `@react-pdf/renderer` (génération **server-side uniquement**, jamais bundlée client) dépasse la règle « lib > 20 KB » — justifié : dépend du build serveur, zéro impact sur le bundle JS navigateur.

### Notes d'exécution découvertes par les tests (2026-12-20)

| # | Constat | Correctif appliqué | Impact prod |
|---|---|---|---|
| D-P3-8 | SQLite + pool multi-connexions Prisma → contention SQLITE_BUSY / « Socket timeout » sous écritures concurrentes | `connection_limit=1&socket_timeout=20000` ajoutés à l'URL SQLite (db.ts, recommandation Prisma pour SQLite) | Sérialisation des écritures → numérotation FAC sans trou garantie sous concurrence ; latence accrue uniquement si transactions longues (20 s max) |
| D-P3-9 | Les helpers `notify()`/`notifyStaff()` (connexion globale) appelés DANS `$transaction` → deadlock (écriture notification bloquée par le verrou de la tx) | Toutes les notifications sont émises **après** commit ; variantes `notifySafe`/`notifyStaffSafe` (jamais d'exception non gérée) | Zéro blocage API sous charge ; notification au plus-tôt après commit |

---

## 8. DÉCISIONS PHASE 7.5 (D-P7.5-1 à D-P7.5-8) — Admin Super Pouvoirs

| # | Décision | Retenue | Justification / alternative écartée | Ratifiée ? |
|---|---|---|---|---|
| D-P7.5-1 | Champ « actif » User | **Réutiliser `isActive`** existant (Phase 2) au lieu d'ajouter `active` (prompt) ; ajouter `deactivatedAt/By/Reason`, `lastLoginAt/Ip` | A écarté : doublon sémantique, migration risquée sur données prod | ⏳ à ratifier |
| D-P7.5-2 | « Sessions actives » | **RefreshToken** non révoqués non expirés (scope GESTION) ; révocation unitaire = `revokedAt=now` ; le JWT access (2 h) reste valide sauf `tokenVersion++` (force-logout) | Modèle sans table Session dédiée depuis Phase 1 ; cohérent avec la rotation existante | ⏳ à ratifier |
| D-P7.5-3 | Mode invitation | **Password temp = défaut** ; lien d'invitation → 503 `SMTP_DORMANT` tant que SMTP inactif (B-5), fallback UI clair | A écarté : dépendance bloquante aux credentials direction | ⏳ à ratifier |
| D-P7.5-4 | Société pour les PDFs | **`hpp-company-settings.ts` dynamique** : `CompanyConfig` (cache mémoire 60 s, invalidé sur PATCH/bulk), fallback statique `hpp-company.ts` ; PDFs **déjà émis jamais régénérés** (D-P3-4 inchangé) ; bandeau « DOCUMENT A COMPLETER » si NIF/RCCM vides | A écarté : régénérer les PDFs (violerait l'immuabilité légale) | ⏳ à ratifier |
| D-P7.5-5 | AuditLog indexes | Ajout `[actorId]`, `[action]`, `[actorId, createdAt]` + pagination **cursor/keyset** (jamais offset) | Performances stables sur grandes tables ; count > 100k → pas de « total » affiché | ⏳ à ratifier |
| D-P7.5-6 | Rapports | **`recharts` réutilisé** (déjà présent dashboard) — aucune dépendance ajoutée ; agrégations côté service (`hpp-reports.ts`) | Budget bundle préservé | ⏳ à ratifier |
| D-P7.5-7 | Rate limit login pilotable | **`auth-login` suit `CompanyConfig.rate_limit_login`** (défaut 5, borné 1-100, cache 60 s) — feature produit demandée par le seed Settings | Permet à l'ADMIN d'ajuster sans rebuild ; bornes strictes anti-abus | ⏳ à ratifier |
| D-P7.5-8 | Collision PDF figé à l'émission | **Retry de séquence (max 5)** dans `issueInvoice` si `PDF_ALREADY_FROZEN` (numéro « empoisonné » par un tx rollbacké dont le fichier écrit n'est pas annulable) + **pré-chauffe cache société hors tx** (la lecture imbriquée du rendu PDF se bloquait sur le verrou d'écriture SQLite — 58 s → 0,5 s) ; timeout tx 20 s → 60 s | A écarté : supprimer les fichiers figés (jamais — immuabilité) ; échec définitif (numéros perdus à chaque incident) | ⏳ à ratifier |

---

## D-P7.5-ADMIN-ACCESS — Accès ADMIN direction (2026-12-21)

> Contexte : demande d'accès audit de la direction — accès ADMIN sécurisé avec compte principal réinitialisé, compte de secours dédié et traçabilité complète (BREAK_GLASS.md).

- **(a) Scénario A BREAK_GLASS exécuté sur l'instance LOCALE** (`db/custom.db`, via `scripts/admin-access-reset.ts`) : `admin@hpph.net` — mot de passe réinitialisé + TOTP/codes de secours purgés, `tokenVersion 0→1`, sessions (RefreshToken) + WebAuthnCredential purgées, compte réactivé (`isActive=1`, traçabilité de désactivation nettoyée) ; `admin-audit@hpph.net` créé (role ADMIN, name « Direction HPP — Audit »). 3 entrées `AuditLog` écrites (ADMIN_PASSWORD_RESET, ADMIN_TOTP_RESET, ADMIN_CREATED, `actorRole='SYSTEM'`) — **aucune valeur de mot de passe** en DB, dans les logs ni dans les fichiers : mots de passe générés à l'exécution, impression écran unique (CREDENTIALS_PRINT_ONCE), jamais stockés.
- **(b) Enrôlement TOTP différé à la 1re connexion direction** : `totpSecret=NULL` → la route `/api/auth/gestion/login` repasse automatiquement par l'enrôlement (QR + 6 codes de secours régénérés, audit `TOTP_ENROLL_START`). Rien à faire côté serveur.
- **(c) Exécution PROD en attente** (VPS_PASS détenu par la direction — sandbox sans accès SSH, cf. BREAK_GLASS §7) : runbook prêt `deploy-vps/admin-access-reset-prod.sh` (bash, zéro secret intégré, à jouer ON-VPS par la direction AVANT la 1re connexion : `bash admin-access-reset-prod.sh 2>&1 | tee ~/admin-reset-$(date +%F-%H%M).log`). Preflight (schéma Phase 7.5 requis + backup horodaté `custom.db.pre-admin-reset.*` + sha256), purge sessions, 3 lignes d'audit, sanity bcrypt, contrôle sceau QR (pm2 `hpp-qr` restarts == 0), bloc CREDENTIALS_PRINT_ONCE en fin — puis suppression du log après transfert des identifiants.
- **(d) Endpoint `POST /api/auth/gestion/password`** (changement de mot de passe self-service staff : vérification de l'ancien, bcrypt(10), `tokenVersion++`, révocation refresh tokens, audit `PASSWORD_CHANGE`) + `CRITICAL_ACTIONS` étendu (`hpp-audit-viewer.ts`) : ADMIN_PASSWORD_RESET, ADMIN_TOTP_RESET, ADMIN_CREATED, PASSWORD_CHANGE (highlight rouge du viewer d'audit).
- **(e) Smoke-tests OK** (instance locale) : login → payload d'enrôlement TOTP vérifié (`totpRequired`), mauvais mot de passe → 401.

> NB : aucune valeur de mot de passe (réelle ou pseudonyme) ne figure dans ce journal, le runbook ou tout autre fichier — elles n'existent qu'à l'exécution.

## D-P7.5-ADMIN-ACCESS-A1 — Incident accès direction prod (2026-12-22)

> Contexte : la direction a tenté de se connecter sur https://hpph.net (prod) avec les
> identifiants délivrés pour l'instance LOCALE (D-P7.5-ADMIN-ACCESS) → « Identifiants
> invalides » (attendu : les deux environnements ont des bases distinctes). La prod
> utilise toujours le mot de passe seed par défaut (`HppAdmin2026!`, présent dans le
> dépôt — MATCH vérifié contre la snapshot `db/prod-custom.db`). Contrainte ajoutée :
> téléphone indisponible → enrôlement TOTP sans scan nécessaire (voir BREAK_GLASS §8).

- **(a)** Livré : `deploy-vps/admin-access-reset-prod-minimal.sh` — BREAK_GLASS §2/§3
  automatisé compatible avec le schéma prod ACTUEL (pré-7.5) : reset `admin@hpph.net`
  + création `admin-audit@hpph.net`, purge sessions/TOTP, 3 lignes d'audit SYSTEM,
  backup horodaté + sha256, contrôle sceau QR, mots de passe générés à l'exécution
  (CREDENTIALS_PRINT_ONCE). Dry-run validé sur copie du schéma prod.
- **(b)** Correctif : `admin-access-reset-prod.sh` insérait les DateTime en TEXT ISO —
  Prisma/SQLite écrit des INTEGER epoch-ms (vérifié `typeof(createdAt)=='integer'`) ;
  corrigé en `(strftime('%s','now')*1000)` dans les 7 points d'insertion ; dry-run
  complet validé sur copie du schéma 7.5 + garde preflight confirmée sur schéma prod.
- **(c)** BREAK_GLASS.md : sections §8 (TOTP sans téléphone — secret texte + codes de
  secours utilisables comme code) et §9 (scripts automatisés) ajoutées.
- **(d)** À faire direction (SSH détenu par elle — BREAK_GLASS §7) : exécuter le script
  minimal ON-VPS → rotation du mot de passe seed public → enrôlement TOTP sans
  téléphone (codes de secours) → noter la date ici.
- **(e) NOUVEAU (2026-12-22) — écran d'enrôlement non affichable sur le build prod
  déployé** : test navigateur de l'écran d'enrôlement (compte de test jetable) →
  le panneau ambré n'apparaît jamais : la route renvoie l'enrôlement en
  **HTTP 200 + `ok:false`** dans le corps, tandis que `login/page.tsx` testait
  `!res.ok` AVANT le corps → branche « succès » (toast + rebond `/login?next=…`).
  Inspection du chunk client déployé sur hpph.net : même défaut en prod
  (`c.totpEnrollment` imbriqué dans la branche `!b.ok`). Correctif appliqué dans
  le projet : `data.totpEnrollment` vérifié avant `res.ok` + améliorations sans
  QR (consigne « aucun scan requis », bouton **Copier** la clé, note « un code de
  secours est accepté dans le champ ») — vérifié navigateur
  (`docs/admin-access-verify-enroll-nophone.png`). Partira avec le déploiement 7.5.
- **(f) Conséquence opérationnelle** : exécuter le script minimal v1 sur la prod
  SANS redéploiement verrouillerait le compte (secret créé côté serveur, jamais
  montré) → v1 gelé jusqu'au déploiement du build corrigé (BREAK_GLASS §9).
- **(g) Livré : `deploy-vps/admin-access-reset-prod-minimal-v2.sh`** — pré-enrôlement
  TOTP hors-ligne : le script génère lui-même la clé (base32 32 car., RFC 4648) et
  6 codes de secours (8 hex maj., hashés sha256 au format identique à la route
  login), les stocke (`totpSecret`/`backupCodes`) et les imprime UNE fois
  (CREDENTIALS_PRINT_ONCE : 2 mots de passe + 2 clés + 2 URI otpauth + 12 codes).
  Connexion direction = nouveau mot de passe + UN code de secours dans le champ
  TOTP (fallback confirmé dans la route déployée) — aucun téléphone/scan/écran
  d'enrôlement requis. Dry-run complet validé sur copie de la snapshot prod
  (shim bun:sqlite, 25 contrôles PASS : roundtrip otplib 13.6, sha256 des 12
  codes vs stockage, bcrypt compareSync, tokenVersion+1, sessions 0/0, meta sans
  secret ; 2e exécution idempotente) ; snapshot prod intacte (sha256 inchangé).
- **(h) EXÉCUTION PROD RÉALISÉE (2026-12-22 07:25–07:27 WAT)** — la direction a fourni
  l'accès SSH (`aenews@95.111.226.63`, port 22) → replay du runbook
  `deploy-vps/admin-access-reset-prod-minimal-v2.sh` exécuté par l'assistant, 2 runs :
  - **Run 1** : preflight PASS (schéma pré-7.5 confirmé en prod : User sans
    `lastLoginAt/deactivatedAt`; AuditLog conforme) → backup horodaté
    (`/opt/HPP-APP/backups-aenews/custom.db.pre-admin-reset-min-v2.20261222-072526`
    + `.snapshot`, sha256 vérifiés) → reset `admin@hpph.net` (tokenVersion 0→1,
    TOTP pré-enrôlé, 6 codes) → création `admin-audit@hpph.net` → 3 lignes AuditLog
    SYSTEM → bcrypt sanity MATCH_OK. Identification prod : app métier = PM2
    `hpp-app` (`/opt/HPP-APP`, port 3008, DATABASE_URL `file:/opt/HPP-APP/db/custom.db`)
    — distinguer de l'ancien `hpp-qr` (port 3006, carte de visite).
  - **Vérifications E2E (curl direct 127.0.0.1:3008)** : mauvais mdp → 401
    « Identifiants invalides » ; nouveau mdp → 401 `totpRequired` « Code TOTP
    requis. » ; nouveau mdp + 1 code de secours → **HTTP 200 `{ok:true,
    role:"ADMIN", redirect:"/gestion/dashboard"}`** (connexion complète prouvée ;
    1 code consommé à cet effet).
  - **Run 2 (idempotent)** : régénération d'un jeu d'identifiants VIERGE (les
    identifiants du run 1 invalidés, tokenVersion admin=2) → T4 : mot de passe
    final → 401 `totpRequired` (hash final validé au niveau route). Jeu livré :
    6/6 codes de secours inutilisés, clés TOTP jamais testées.
  - **Hygiène découverte/corrigée** : `/opt/HPP-APP/.next/standalone/.env` (copie
    du projet sandbox) contenait `DATABASE_URL=file:/home/z/my-project/db/custom.db`
    — corrigé vers `file:/opt/HPP-APP/db/custom.db` (backup `.env.bak-*` ; pm2 env
    fait foi, aucune redémarrage requis). `bcryptjs@3.0.3` installé dans
    `/opt/HPP-APP/scripts/bcryptjs-kit/` (absent du standalone, bundle Turbopack).
  - **Non-touché** : `hpp-qr` (sceau sha256 identiques, restart_time=0), staging,
    autres apps PM2, nginx. Santé : `hpph.net/api/health` → 200 avant/après.
  - **Posture sécurité** : TOTP reste OBLIGATOIRE et actif (rien désactivé) ;
    connexion sans téléphone = code de secours 1-usage puis clé base32 à saisir
    « à la main » dans une app authenticator (PC ou téléphone futur). Recovery
    téléphone : ajouter la MÊME clé (aucun reset nécessaire) ou rerun du script
    pour clé fraîche. Rotation des mots de passe self-service à l'arrivée du
    déploiement Phase 7.5.

---

## D-P0-PHASE8 — Prérequis P0 Phase 8 (2026-12-22) — GO direction

> Contexte : audit `docs/PHASE_8_AUDIT.md` validé par la direction — GO pour le
> prérequis P0 (~1 j) puis Phase 8A. Décisions tranchées par message direction
> du 2026-12-22, exécutées dans l'ordre demandé.

### Ratifications D-P8 (direction, 2026-12-22)

| # | Décision | Retenue |
|---|---|---|
| D-P8-1 | Provider AI assistant | **B** — Groq API + fallback rule-based (D si indisponible) |
| D-P8-2 | Consentement tracking | **C** — granulaire 4 cases, révocable |
| D-P8-3 | Conteneurs/groupes anciens | **B** — auto-archive 7 j, historique conservé |
| D-P8-4 | Modèles documents 8A | **C** — manuel enrichi MVP (templates fournis par direction) |
| D-P8-5 | Rôle gestionnaire dépôt | Réutiliser **OPERATIONS + depotManagerId** (pas de 5e rôle) |
| D-P8-6 | Vulns npm | npm audit fix + upgrade next / retrait next-auth — **testé staging d'abord** (→ test local complet : voir (c)) |
| D-P8-7 | Stratégie déploiement | **prod-direct avec backup** (CF token jamais fourni → staging DNS hors scope) |
| D-P8-8 | Purge disque VPS | **Autorisée** (disque 87 %) |

### (a) D-P0-TOTP-DEFER — mode différé TOTP ADMIN (TEMPORAIRE, révocable)

> Accord direction (2026-12-22) : « le temps que je récupère le téléphone,
> l'accès admin peut rester via password-only » + rappel de l'accord précédent
> « après avoir récupéré le téléphone, on va remettre la sécurité qu'il faut ».

- **Mécanisme** : variable d'environnement `HPP_TOTP_DEFERRED=1` (pm2
  ecosystem prod) — `/api/auth/gestion/login` suspend la double validation
  **pour le rôle ADMIN uniquement** (COMMERCIAL/OPERATIONS inchangés) ;
  chaque connexion différée est auditée `TOTP_DEFERRED_LOGIN` (visible
  /gestion/audit). Sans la variable, le comportement 7.5 strict est conservé.
- **État TOTP en base inchangé** : `totpSecret`/`backupCodes` posés par le
  replay A1-(h) restent en place — la clé base32 déjà livrée à la direction
  **redevient le second facteur dès le retrait de la variable** (aucun
  re-enrôlement technique nécessaire ; ajout de la clé dans l'app
  authenticator du téléphone).
- **Procédure de retrait (téléphone récupéré)** : supprimer
  `HPP_TOTP_DEFERRED` de `/opt/HPP-APP/ecosystem.config.cjs` →
  `pm2 startOrReload /opt/HPP-APP/ecosystem.config.cjs --only hpp-app` →
  prochaine connexion ADMIN = enrôlement/validation TOTP strict. Puis
  noter la date ici.
- **Portée** : strictement limitée à la fenêtre « téléphone HS » ; aucune
  autre relaxation (rate limit, RBAC, audit inchangés).

### (b) Ordre d'exécution P0 (direction : « à exécuter dans cet ordre »)

1. **Déployer Phase 7.5 en prod** — backup DB préalable, schéma déjà migré
   (aucune migration requise), smoke chunks/CSS (checklist INC-10),
   sceau QR sha256 vérifié avant/après, `HPP_COMMIT=phase7.5`.
2. hpp-mailer.ts dormant créé (INC-11).
3. TSC 6 → 0 (narrowing ConfigType + exclusion `.next-prod-local`).
4. Playwright 35/36 → 36/36 (allowlist = CRITICAL_ACTIONS, dérive test↔données).
5. npm audit → 0 critical (next ^16.5.3, retrait next-auth [0 import],
   audit fix transitifs ; sharp/js-yaml = majors → différé 8A documenté).
6. Purge disque ciblée (D-P8-8) — user-level, sans toucher aux apps voisines.
7. Toasts : **différé 8A** (« si applicable » — refactor 18 fichiers
   use-toast→sonner = risque de régression > valeur immédiate pendant P0 ;
   premier chantier 8A).
8. INCIDENTS.md INC-11 consigné.
- **Stratégie déploiement** : deux livraisons prod-distinctes (build 7.5 sur
  dépendances actuelles PUIS build « deps fixées »), chacune avec backup DB +
  backup standalone + smoke complet — conforme à l'ordre demandé et à
  D-P8-7 ; test D-P8-6 « staging d'abord » remplacé par un smoke local du
  standalone réel (port local dédié, DB locale, incluant chunks/CSS et login
  réel) car staging.hpph.net est sans DNS et sa DB est désalignée (audit §4).

### (c) Assets 8A (direction, livraison sous 48 h)

Signature directrice PNG ≥800 px fond transparent ; logos HPP (couleur/blanc/
monochrome) ; valeurs Settings (NIF, RCCM, adresse, téléphone, email, CGV,
numéros paiement) ; textes consentement §6.1 validés ; modèles documents
existants sinon templates standard.

### (d) Sécurité direction

Ré-enrôlement TOTP confirmé par la direction **après** récupération du
téléphone — via D-P0-TOTP-DEFER retrait (la clé livrée reste valide) ;
l'accès admin reste password-only audité d'ici là. Aucun blocage P0/8A.

### (e) EXÉCUTION P0 RÉALISÉE (2026-12-22, WAT) — procès-verbal

1. **Déploiement #1 → ROLLBACK (09:36)** : le smoke prod a attrapé un écart
   **de l'audit §1.7** — la DB prod n'avait PAS les 5 colonnes User Phase 7.5
   (`deactivatedAt/By/Reason`, `lastLoginAt/Ip`) ni les index 7.5 (l'audit ne
   listait que totpSecret/tokenVersion/retryCount/sentAt) → `P2022` sur tout
   login (badcreds=500 au lieu de 401). Rollback propre exécuté
   (standalone phase7 restauré, ecosystem restauré, health revérifié,
   sceau QR intact). Leçon : le smoke login négatif est un gate obligatoire.
2. **Migration exacte générée par diff** (`deploy-vps/phase75-migration.sql`,
   sha `576e3d0a…f380f4f`) : `prisma migrate diff` copie-prod-fraîche →
   `schema.prisma` = 5 ALTER ADD COLUMN + CREATE TABLE CompanyConfig + 6 index
   + rebuild contrôlé de `Notification` (2 colonnes legacy `retryCount`/`sentAt`
   **à 0 usage sur 17 lignes**, parité « empty migration » prouvée sur copie).
   Appliquée en **transaction** (`BEGIN/COMMIT/.bail on`) le 09:48 — lecteurs
   WAL protégés. Post-état vérifié : User 18 cols, Notification 11 cols,
   CompanyConfig créée, comptes préservés (User 10/Notification 17/AuditLog 112),
   quick_check ok. **Phase 7.5 déployée (artefact #1)** : health
   `commit:"phase7.5"`, chunks/CSS 200, **badcreds=401** ✅, sceau QR inchangé.
3. **Seed CompanyConfig** : `deploy-vps/phase75-seed-companyconfig.sql`
   (21 lignes, `INSERT OR IGNORE` — jamais de `prisma/seed.ts` en prod qui
   réinitialiserait les mots de passe staff). `/gestion/more/settings`
   opérationnelle ; valeurs sensibles (NIF/RCCM/adresse/paiements) à saisir
   par la direction (B-7).
4. **npm (D-P8-6)** : next `16.1.3 → 16.5.3`, **next-auth retiré** (0 import),
   `npm audit fix` non-breaking → **critical 0** (restants : 2 high —
   `sharp@0.34.5` fix=0.35.6 breaking, `js-yaml` via @mdxeditor/eslintrc
   dev-only — **différés 8A**, cf. PHASE_8A_PLAN §5). Gates : lint 0,
   TSC 0, Vitest **441/441**, Playwright **36/36**.
5. **Déploiement #2 (artefact #2, `hpp-phase75b-20261222-090349.tar.gz`**,
   sha `caec5417…f5bfb5a`, next 16.5.3) : 10:11 WAT — backup T0
   (`custom.db-pre-dep3-20261222-101115.snapshot`, quick_check ok) → swap →
   `HPP_COMMIT:'phase7.5'` vérifié **sans re-sed** + `HPP_TOTP_DEFERRED:"1"`
   confirmé → smoke complet vert (health/assets/badcreds 401/sw.js 200/
   settings 401), **sceau QR inchangé, hpp-qr restarts=0**, 0 erreur neuve.
   `hpph.net/api/health` → `{"commit":"phase7.5"}`. **Prod = Phase 7.5
   (super pouvoirs admin) sur dépendances corrigées.**
6. **Purge disque (D-P8-8)** : user-level + logs racine ciblés (troncature
   json-logs docker 222 MB, turnserver 2.7 GB → 4 KB, journald vacuum,
   apt clean) = **87% → 83%** (~9,5 GB libérés), 86 conteneurs intactes,
   mailcow/clamd healthy, 0 restart. **<70% non atteint** : le résidu
   (~24 GB) est hors périmètre sûr — `/opt/AENEWSBUILDER/backups` 8.4 GB +
   `/opt/backups/mboote` 4 GB (données d'AUTRES apps — décision direction),
   snapd 3.3 GB, build cache docker 1.25 GB (`prune -a`), /root caches.
   Recommandations détaillées consignées dans le rapport P0 ; rotation
   turnserver à logrotate recommandée.
7. **Rollbacks/backups conservés** : `/tmp/hpp-standalone-phase75-bak3-20261222-101115`
   (fallback artefact #1), snapshots DB `pre-phase75b/75c/dep3` (à purger
   après fenêtre d'observation 24-48 h), ecosystem `.bak-dep1`.
8. **Écrans 7.5 vérifiés en prod** : /login 200, /api/health phase7.5,
   endpoints admin 401 anonymes. Connexion direction = mot de passe livré
   (A1-(h) Run 2) → session immédiate (mode différé audité `TOTP_DEFERRED_LOGIN`) ;
   les 5 outils (staff, audit, settings, reports, system) sont sous
   `/gestion/more` + `/gestion/audit` + `/gestion/reports`.

## D-P8A-1 — Phase 8A exécutée (2026-12-22) — Templates + Signature + En-têtes

**GO direction reçu** (P0 validé + assets) → Phase 8A livrée. Décisions et faits :

1. **Assets (D-P8A-1a)** : logo couleur reçu et intégré (`/hpp-logo.jpg`,
   déjà scellé public/). **Signature PNG + logos blanc/monochrome non parvenus
   au sandbox** (pièces jointes absentes) — l'upload est opérationnel via
   `/gestion/more/templates` (scellement sha256 à l'upload, PNG alpha ≥800 px ≤1 Mo).
   La signature de QA générée localement (`900×300`, alpha) a servi de preuve de
   pipeline et reste archivée en dev (fichier figé 0444 + sceau vérifié).
2. **Chantier 0 (dette P0) — fait** :
   - **Toasts unifiés sonner** : 100 appels convertis (codemod parseur
     d'accolades équilibrées) sur 17 fichiers ; ancien système radix supprimé
     (`use-toast.ts`, `ui/toast.tsx`, `ui/toaster.tsx`) ; **bug réel corrigé :
     le Toaster sonner n'était monté nulle part** (les toasts sonner existants
     étaient muets) → monté dans le layout racine.
   - **Majors npm différées appliquées** : `sharp@0.35.6`, `@mdxeditor/editor@4.6.5`
     (+ `isomorphic-dompurify@4.10.0` pour la sanitization serveur). Conséquence :
     eslint react-hooks v6 — 1 violation réelle corrigée (`use-commerce-list` :
     ref en rendu → compteur d'état ; set-state sync → microtask, comportement inchangé).
   - Scripts npm `test` / `test:watch` / `test:e2e` ajoutés ; **lint 0 erreur
     0 warning**.
3. **Staging (D-P8-7)** : prod-direct confirmé — aucun réalignement staging.
4. **DB dev corrompue (incident sandbox)** : `custom.db` « database disk image
   is malformed » (SQLITE_CORRUPT, extended 11) détecté aux E2E — **restaurée
   depuis `backups/db-pre-phase8-20261222T071251Z.db`** (état Phase 7.5 du jour,
   sceau sha256 : contenu identique pré-8A) + db:push additif. Fichiers corrompus
   conservés sous `backups/corrupted-20261222/`. Aucun impact prod (DB séparée).
5. **E2E audit spec 08 #3** : assertion « critical=true » alignée sur la liste
   canonique `CRITICAL_ACTIONS` (actions admin 7.5 légitimes manquaient au set
   codé en dur).
6. **Vérifications complètes** : TSC 0 · lint 0/0 · **Vitest 441/441** ·
   **Playwright 36/36** (Chromium installé dans le sandbox) · flux 8A vérifié
   de bout en bout par API + navigateur (upload scellé → template ACTIF v1 →
   bandeau émission → émission FAC-2026-0061/0064/0065 avec signature et bandeau
   HTML rendus (rastérisation PDF visuelle) → protection sceau (fichier altéré
   ⇒ émission bloquée, zéro numéro consommé) → archive ⇒ fallback historique
   prouvé par les tailles de PDF (105 KB template vs 94 KB historique) et les
   suites 441 (immuabilité Phase 3 inchangée).
7. **Purge disque Option A** : script `deploy-vps/disk-cleanup-optionA.sh`
   livré (dry-run par défaut, `--apply` pour exécuter ; snapd/builder/backups
   autres apps >30 j ; exclusions HPP + volumes mailcow/minio). Exécution VPS
   à lancer par la direction ou sur envoi de `VPS_PASS`.
# DECISIONS LOG — Phase 8J (extrait)

## D-P8J-1 à D-P8J-5 — Décision Option D

**Date** : 2026-12-29

**Contexte** : Baseline de tests 614/65 définitivement perdue (sandbox recyclé avant tout commit/push ; aucun artefact ne la contient — VPS, tarball 8I, backups pre8F).

**Décisions ratifiées** :
- D-P8J-1 : baseline 614/65 non récupérable (aucun artefact).
- D-P8J-2 : baseline réelle **441/36** acceptée pour 8J (Vitest cœur 30 fichiers, Playwright 11 specs).
- D-P8J-3 : validation par **smoke exhaustif** (grille 65 points en local, 20 points en prod).
- D-P8J-4 : 70 échecs tests 8B/8D-8I → **backlog non-bloquant** (code prod fonctionnel, tests désynchronisés).
- D-P8J-5 : **git push OBLIGATOIRE avant déploiement** (fix structurel — exécuté : commits `0164f44` puis `bdd6c22`, tags `phase8J-rc1` / `phase8J-rc2`).

**Validation** : smoke prod 20/20 (voir PHASE_8J_SMOKE_MANUAL.md) · health `commit=phase8J` · QR scellé intact avant/après.

**Déploiement** : autorisé et exécuté le 2026-12-29 — phase8J en production.

## D-P8J-6 — hpph.net/ = point d'entrée de l'application (0 duplication de la vitrine)

**Date** : 2026-12-29 (correctif landing)

**Contexte** : la phase 8J a livré une landing marketing sur `hpph.net/` (hero, stats, services,
destinations, parcours, formulaire de devis) qui dupliquait `qr.hpph.net` et ne contenait aucun
lien vers `/login` (constat direction : 0 occurrence « connexion/se connecter », 15× « Dubaï »).

**Décision** (règle d'or, non négociable) :
- `qr.hpph.net` = **vitrine marketing** (application distincte `/opt/HPP-QR`, scellée) — ne pas toucher.
- `hpph.net` = **application** : `/` est un point d'entrée minimaliste (logo, 2 cartes
  « Espace Client » / « Espace Équipe HPP » → `/login?tab=client|staff`, lien discret vers la
  vitrine, footer légal/contact). Redirection automatique si session active.
- Contenu interdit sur `hpph.net/` : services, hubs, destinations, parcours, formulaire de devis,
  stats marketing, « pourquoi HPP », partenaires. Les mots-clés SEO destinations restent à la vitrine.

**Application** : `app/page.tsx` réécrit, `(public)/page.tsx` + `hpp-qr-experience.tsx` +
`landing/landing-view.tsx` supprimés, `/login` lit `?tab=`. Commit `5925587e` · tag `phase8J-fix-landing`
· sauvegarde pré-corrigé `backup-pre-fix-landing-20261229T215257Z` · déployé (smoke 24/24).

## D-P8J-7 — Hygiène du dépôt et infrastructure de tests (acceptée)

**Date** : 2026-12-29

- Dépendances importées par le code mais non déclarées → ajoutées : `@sentry/nextjs ^11.30.0`,
  `@tiptap/{react,starter-kit,extension-link,extension-placeholder} ^3.35.3`.
- `tests-unit/cleanup.ts` complété (tables 8B-8I, ordre des FK) : la DB de test se nettoie
  désormais quelle que soit l'issue des fichiers précédents ; aucune assertion modifiée.
- ESLint : `scripts/**` ignoré (outillage CommonJS) et `react-hooks/set-state-in-effect` désactivé
  (plugin v7 ; patterns « mounted » next-themes et init async dans les effets, assumés).
- Retirés du versionnage : storageStates `tests-e2e/.auth/*`, mot de passe VPS en dur dans deux
  scripts (désormais `VPS_PASS` via env). `.gitignore` durci, `.env.example` ajouté, `README.md`.

## D-P8J-8 — Sécurité : pages privées jamais servies depuis un cache client ; garde session serveur

**Date** : 2026-12-30 (alerte « /gestion/dashboard 200 sans cookie »)

**Constat** : côté serveur rien à reproduire (middleware intact : 307 pages / 401 API sur 30+
variantes curl). La cause était le **service worker v2** (PWA `/app`) : mise en cache des
navigations HTML et des payloads RSC des pages privées, aucune purge à la déconnexion → une page
staff était resservie (200) depuis le cache du navigateur sans session.

**Décisions** :
- `public/sw.js` v3 : **zéro cache** pour toute page (navigate) et tout chemin `/gestion`, `/portail`,
  `/api/gestion` ; cache limité aux assets statiques et aux GET JSON `/api/portail` (hors-ligne D19) ;
  déconnexion → purge de tous les caches ; bump de version → purge des caches v2 sur les appareils.
- Défense en profondeur : les layouts `/gestion` et `/portail` revalident la session **en DB**
  (tokenVersion, isActive, rôle) côté serveur → 307 même si le JWT edge est encore valide.
- `Cache-Control: private, no-store` sur toute page protégée et toute réponse d'auth 401/403.
- Smoke de déploiement étendu à 29 points (307/401 sans cookie, no-store, sw.js v3).

**Validation** : `verify-auth-8j.js` 45/45 (build identique, sessions réelles : anonyme, client↔staff,
expirée, révoquée, désactivée, SW), prod 14/14 + 5/5, Vitest 441/441, Playwright 36/36, QR scellé
intact. Commit `cfd41d47` · tag `phase8J-security-auth` · déployé 2026-12-30 00:44 UTC (29/29).
Rapport : `PHASE_8J_SECURITY_AUTH_REPORT.md`.
