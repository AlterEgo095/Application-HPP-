# PHASE 8J-SÉCURITÉ — AUDIT AUTHENTIFICATION & CORRECTIF (production hpph.net)

Date : 2026-12-30 00:44 UTC · Déclencheur : alerte direction « `GET /gestion/dashboard` sans cookie → 200 OK
(contenu admin accessible) » · Cible : `https://hpph.net` (PM2 `hpp-app`, port 3008) · Commit : `cfd41d47`
(tag `phase8J-security-auth`), poussé **avant** déploiement (D-P8J-5).

## 1. Constat reproduit — et ce qu'il était réellement

| Test (curl, **sans cookie**) | Production avant correctif | Production après |
| --- | --- | --- |
| `GET /gestion/dashboard` | **307** → `/login?next=/gestion/dashboard&scope=gestion` | 307 + `Cache-Control: private, no-store` |
| `GET /portail/home` | **307** → `/login?next=/portail/home` | 307 + `no-store` |
| `GET /api/gestion/clients` | **401** | 401 + `no-store` |
| `GET /api/portail/me` | **401** | 401 + `no-store` |

Variants testés sans cookie (tous → 307 ou 401/404, jamais 200 avec contenu privé) : `HEAD`,
`Accept: text/html`, `RSC: 1`, `Next-Router-Prefetch: 1`, `X-Forwarded-For` falsifié, cookies
garbage/mal formés/vides, cookie de l'autre espace, `/gestion`, `/gestion/`, `/gestion/dashboard/`,
`//gestion/dashboard`, `/gestion//dashboard`, `/GESTION/dashboard`, `/%67estion/dashboard`,
`/gestion%2Fdashboard`, `/gestion/./dashboard`, `/api//gestion/clients`, `/api/gestion//clients`,
`/API/gestion/clients`, `/api/gestion/%63lients`.

**Côté serveur, aucune faille** : le middleware (`src/middleware.ts`) est intact (0 changement
entre le déploiement précédent et le correctif landing — `git diff` vide sur middleware, RBAC,
`/api/auth`, `/gestion`, `/portail`), il vérifie signature JWT + `scope` + rôle, et redirige.

**La cause réelle était côté client : le service worker v2** (`public/sw.js`, installé via la page
PWA `/app`). Sa stratégie « stale-while-revalidate » s'appliquait à **toutes** les requêtes GET non
API, y compris les navigations HTML et les payloads RSC des pages privées, et **rien n'était purgé à
la déconnexion**. Sur un appareil où un membre de l'équipe s'était connecté, `/gestion/*` était
resservi **depuis le cache du navigateur (200)** sans aucune session. Reproduction contrôlée sur le
build de production (`scripts/sw-rsc-cache-experiment.js`, cookie supprimé) :

| | SW v2 (avant) | SW v3 (après) |
| --- | --- | --- |
| Entrées privées en cache après visite de `/gestion/dashboard` | `…/gestion/dashboard`, `…/gestion/clients` | **aucune** |
| Requête RSC `/gestion/clients` sans cookie | **200, servie par le SW** (`fromSW=true`, payload staff) | **307** réseau (`fromSW=false`) |
| Caches après déconnexion | `hpp-sw-v2` conservé | **purgés** |

## 2. Correctifs livrés

| # | Fichier | Changement |
| --- | --- | --- |
| 1 | `public/sw.js` → **v3** | Aucune navigation HTML/RSC interceptée ; `/gestion`, `/portail`, `/api/gestion` jamais mis en cache ; cache limité aux assets statiques (`/_next/static`, images, polices, manifest) et aux GET JSON `/api/portail` (mode hors-ligne D19) ; toute requête `/api/auth/{gestion\|portail}/logout` purge **tous** les caches ; bump `hpp-sw-v3` → les caches v2 des appareils existants sont supprimés à l'activation (vérifié en prod : `scripts/sw-prod-check.js`). |
| 2 | `src/app/gestion/layout.tsx` | Garde serveur : `getSession('GESTION')` revalide en DB (tokenVersion, isActive, rôle ∈ ADMIN/COMMERCIAL/OPERATIONS) → sinon `307 /login?tab=staff`. Comble le périmètre edge (JWT valide mais session révoquée). |
| 3 | `src/app/portail/layout.tsx` | Idem : `getSession('PORTAIL')`, rôle CLIENT → sinon `307 /login?tab=client`. |
| 4 | `src/middleware.ts` | `Cache-Control: private, no-store` sur toutes les pages protégées et les réponses 401/403 (jamais de cache navigateur/intermédiaire), `X-Request-Id` conservé. |
| 5 | Audit API | 150/150 routes `/api/gestion/*` protégées par `withGestion` ; 43/45 `/api/portail/*` par `withClientScope`/`withAnySession` + 2 endpoints WebAuthn de login publics par conception (D20 : challenge + rate limit propres). |

## 3. Tests de sécurité (demandés — exécutés)

Sur le **build de production identique** en local (standalone, sessions réelles : `scripts/verify-auth-8j.js`, **45/45**) :

| Point | Résultat |
| --- | --- |
| `/gestion/dashboard` sans cookie → 307 `/login` | ✅ (idem clients, containers, assistant) |
| `/portail/home` sans cookie → 307 `/login` | ✅ (idem shipments, consent) |
| `/api/gestion/clients` sans cookie → 401 | ✅ (idem dashboard) |
| `/api/portail/me` sans cookie → 401 | ✅ (idem shipments) |
| Login client → `/portail/home` 200 (+ `no-store`) | ✅ |
| Login staff (TOTP) → `/gestion/dashboard` 200 (+ `no-store`) | ✅ |
| Client sur `/gestion/dashboard` → 307 (aucun contenu staff) · `/api/gestion/clients` → 403 | ✅ |
| Staff sur `/portail/home` → 307 · `/api/portail/me` → 403 | ✅ |
| Session **expirée** (JWT signé, `exp` passé) → 307 / 401 | ✅ |
| Session **révoquée** (`tokenVersion` incrémenté, JWT encore valide) → 307 via layout serveur, aucun shell rendu | ✅ |
| Utilisateur **désactivé** → 307 | ✅ |
| Connecté : `/` → `/portail/home` (client) · `/gestion/dashboard` (staff) | ✅ |
| Navigateur : SW v3 actif, aucune URL privée/HTML en cache, déconnexion → caches purgés, `/gestion/dashboard` après déconnexion → `/login` | ✅ |

En **production** (lecture seule, `verify-auth-8j.js https://hpph.net --prod` : **14/14** ;
`sw-prod-check.js` : **5/5**) : 307/401 sans cookie, `no-store`, `sw.js` = `hpp-sw-v3`, cache v2
résidentiel purgé, `/gestion/dashboard` sans session → `/login`.

Non-régression : Vitest cœur **441/441** (+ 12 tests `sw-cache-policy`) · Playwright baseline
**36/36** (11 specs) · TSC 0 · ESLint 0 · QR scellé `20232949…16a3f6f3` intact · qr.hpph.net
HTML sha256 `5f06f43c…` identique avant/après · `hpp-qr` 0 restart.

## 4. Déploiement

- Git push avant déploiement : `main` = `cfd41d47`, tag `phase8J-security-auth`.
- Tarball : `dist/hpp-phase8J-sec-20261230T003355Z-standalone.tar.gz` (90,8 MB)
  · **SHA256 `0959b70ac58f264ac500066a99679171e2ba10c49e1543f95322a8492bf0e972`** (vérifiée sur le VPS).
- Backup T0 : `/opt/backups/hpp/custom.db-pre-phase8Jfix-20261230T004429Z` (integrity ok) et
  `/opt/backups/hpp/hpp-standalone-pre8Jfix-20261230T004429Z` · rollback : `/opt/backups/hpp/ROLLBACK_8J_FIX.md`.
- Swap + `pm2 restart --update-env` (env complet : NVIDIA, VAPID, secret présents) · health `commit=phase8J`.
- Smoke **29/29** (20 historiques + 4 landing + **5 sécurité** : 307 pages, 401 API, `no-store` + `sw.js v3`).
- `error.log` 0 ligne · PM2 error log vide · BUILD_ID local = VPS.

## 5. Points ouverts (backlog 8K)

- **Déconnexion et JWT** : le JWT d'accès reste valide ≤ 2 h après une déconnexion simple (seuls le refresh et les cookies sont révoqués ; la déconnexion globale incrémente `tokenVersion`). Sans cookie, le navigateur ne l'envoie plus — pas d'accès — mais un JWT volé reste utilisable jusqu'à expiration. Décision : incrémenter `tokenVersion` à chaque déconnexion et/ou réduire `ACCESS_TTL_S` (8K-10).
- Cache **IndexedDB** du mode hors-ligne (données API portail, 24 h) non purgé à la déconnexion sur appareil partagé (8K-11).
- `middleware.ts` est la convention dépréciée de Next 16 (fonctionne en prod ; migration vers `proxy.ts` à planifier avec tests, 8K-12).
- Rotation sous 24 h : `VPS_PASS`, `NVIDIA_API_KEY`, token GitHub.
