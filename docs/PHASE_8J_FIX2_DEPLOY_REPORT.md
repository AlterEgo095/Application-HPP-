# PHASE 8J-FIX2 — DÉPLOIEMENT + VÉRIFICATION AUTONOME

Date : 2026-12-30 (UTC) · Précédés de `docs/PHASE_8J_POSTMORTEM_AUDIT.md` (Phase 1, lecture seule).
Commits : `83de5f0c` (audit + garde artefact + smoke 31) · tag `backup-pre-fix-8J-20261230T064641Z`
· déploiements successifs sec2 (statique restauré) → **sec2d final** (closure jsdom + artefact allégé).

## 1. Résumé

| Élément | Résultat |
| --- | --- |
| Cause racine CSS | Tarball « sécurité » du 2026-12-30 sans `next-prod/static/` (build `next build` direct au lieu de `build-standalone.sh`) → 13/17 assets de `/` en 404 → Times serif, pas d'hydratation. Les 4 « 200 » étaient le cache Cloudflare (`cf-cache-status: HIT`). |
| Correction appliquée | (a) rebuild **canonique** `build-standalone.sh` (copie `static/` + `public/` + vérification distDir) ; (b) **garde artefact** : ABANDON si `static/` < 50 fichiers ou `public/sw.js` absent ; (c) **smoke 29 → 31 points** (complétude des assets de `/` tous 200 + police Geist) ; (d) **step 4b** : closure `jsdom`/`isomorphic-dompurify` copiée en entier (le file tracing Turbopack copiait `lru-cache` partiellement → 500 sur les routes sanitize découvert pendant l'auto-vérification, reproduit et corrigé : `POST /api/gestion/text-templates` 500 → **201 avec sanitize** `<script>` supprimé) ; (e) exclusions tar (`*.tar.gz`, `dist/`) — le standalone embarque une copie du dossier projet, chaque tarball contenait donc les précédents (883 MB → **111,4 MB**). |
| Contenu `hpph.net/` | Conforme (page d'entrée minimale Option B — **aucune modification de code** : le contenu signalé était `/login` rendue sans CSS) |
| Sécurité | Conservée : SW v3 (0 page privée en cache, purge logout), gardes serveur `getSession()`, `no-store`, 307/401 |
| Non-régression | 100 % vérifiée (§6) |

## 2. Preuves CSS (avant / après)

| Test | Avant (08:00 UTC) | Après (07:20 UTC) |
| --- | --- | --- |
| Assets `/` référencés → 200 | **4/17** (13 × 404) | **17/17** |
| Assets `/login` → 200 | **4/18** (14 × 404) | **18/18** |
| `/_next/static/css/7af0e173…css` | 404 (`BYPASS`) | **200 `text/css`** |
| `/_next/static/chunks/2cf85b80…js` | 404 | **200** |
| `/_next/static/media/*…woff2` (Geist) | 404 | **200** |
| VPS `ls standalone/.next-prod/static/` | absent (0 fichier) | `chunks/ media/` (142 fichiers) |
| Smoke déploiement | pas de contrôle | **check 30-31 : tous les assets → 200** ✅ |
| Navigateur (prod, mobile 390×844 + desktop 1440×900) | Times serif, boutons natifs | **Geist Sans, cartes navy/red, boutons stylés** (captures) |

## 3. Preuves contenu (avant / après)

- Avant (capture direction 07:32) : « Votre cargaison… », « 15+/500+/24/7 », formulaire « Espace HPP »
  → **c'était `/login` sans CSS** (panneau brand 8J approuvé visible car `hidden lg:flex` inopérant).
  `hpph.net/` lui-même n'a jamais cessé d'être conforme.
- Après (grep prod, UA navigateur) :
  - `cargaison|500+|15+|24/7|pays desservis` → **0 occurrence** ✅
  - `Espace Client` + `Espace Équipe HPP` → présentes ✅
  - `href="/login?tab=client"` + `href="/login?tab=staff"` → 1 chacun ✅
  - `href="https://qr.hpph.net"` (`target="_blank"`, `rel="noopener noreferrer"`) → présent ✅

## 4. Preuves navigation (production, navigateur réel — `shoot-prod-entry.js` **23/23**, 0 erreur console)

Clic « Espace Client » → `/login?tab=client`, onglet Client présélectionné (SSR + client) ✅ ·
clic « Espace Équipe HPP » → `/login?tab=staff` ✅ · lien « Découvrir notre entreprise » →
`https://qr.hpph.net` nouvel onglet ✅ · design login 8J intact (panneau brand) ✅ · mobile 1 colonne /
desktop 2 colonnes · dark mode fond `rgb(10,14,26)` sur les deux viewports ✅.
Redirections session (build identique en local, sessions réelles : `verify-entry-8j.js` **22/22**,
`verify-auth-8j.js` **45/45**) : CLIENT → `/portail/home`, STAFF → `/gestion/dashboard`.

## 5. Preuves sécurité

| Test (curl prod, sans cookie) | Résultat |
| --- | --- |
| `GET /gestion/dashboard` | **307** `/login?next=…&scope=gestion` + `no-store` |
| `GET /portail/home` | **307** `/login` + `no-store` |
| `GET /api/gestion/clients` | **401** |
| `GET /api/portail/me` | **401** |
| Client → `/gestion/dashboard` : 307 · API → 403 (local, sessions réelles) | ✅ |
| Staff → `/portail/home` : 307 · API → 403 (local) | ✅ |
| Session expirée / révoquée / utilisateur désactivé → 307 (local) | ✅ |
| SW v3 : `cacheKeys: ["hpp-sw-v3"]`, 0 HTML/chemin privé en cache, purge au logout (`sw-prod-check.js` **5/5**) | ✅ |

## 6. Preuves non-régression

- Vitest cœur **441/441** (30 fichiers) · Playwright baseline **36/36** (11 specs) · TSC 0 · ESLint 0.
- Bundle : `/` **228,8 KB** · `/login` **243,2 KB** (≤ 250).
- `/login` : split desktop, TOTP, Face ID intacts (23/23 + captures) · `/gestion/*`, `/portail/*` :
  200/307 en smoke · **NVIDIA** : `HPP_LLM_PROVIDER=nvidia`, `NVIDIA_API_KEY` présente, route assistant
  vivante (401 non auth) · Dark mode : `/`, `/login` vérifiés en prod.
- `POST /api/gestion/text-templates` (local, build identique) : **201**, contenu sanitisé
  (`<script>` supprimé par DOMPurify serveur) — bug 500 « lru-cache » corrigé (step 4b).
- QR scellé `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` : **identique avant/après**
  · `qr.hpph.net` : HTML sha256 `5f06f43c074b60e4533fcaa18f42df09` (186 092 o) **identique** ·
  PM2 `hpp-qr` 0 restart · `error.log` remis à zéro au déploiement → **0 ligne après smoke** ·
  PM2 `hpp-app` online · health `{"status":"ok","db":"up","commit":"phase8J"}`.

## 7. Comparaison avec l'état de référence

| Référence | `static/` | hpph.net/ |
| --- | --- | --- |
| 8I (`hpp-standalone-pre8J-20261229T135252Z`) | 18 MB / 528 chunks — complet | état pré-8J (stylé, fonctionnel) |
| 8J landing (`hpp-standalone-pre8Jfix-20261230T004429Z`) | 5 MB / 128 chunks — complet | landing marketing (erreur corrigée en fix1) |
| **Fix2d (déployé)** | **142 fichiers — complet** | page d'entrée minimale (Option B) + design 8J |

La régression CSS n'existait ni à 8I ni au déploiement 8J-landing (les deux packaging étaient
complets) : c'est exclusivement le packaging du déploiement « sécurité » qui a cassé, et il est
désormais impossible de reproduire (garde artefact + smoke 30/31).

## 8. Auto-attestation de l'agent

« Je certifie avoir vérifié personnellement, avec les preuves listées ci-dessus :
- **CSS chargé** : curl 200 sur les 17 + 18 assets référencés (`/` et `/login`), capture navigateur
  prod Geist Sans (desktop light, mobile dark), 0 erreur console ;
- **Contenu conforme** : grep 0 occurrence marketing, 2 cartes, 2 liens `/login?tab=`, lien qr.hpph.net ;
- **Navigation** : 23/23 checks Playwright en prod (clics, onglets présélectionnés, popup qr) ;
- **Sécurité** : 307/401 sans session en prod, SW v3 vérifié (5/5), gardes serveur intactes ;
- **Non-régression** : 441/441 Vitest cœur, 36/36 Playwright, TSC 0, Lint 0, bundles ≤ 250 KB,
  bug jsdom 500 → 201 reproduit et corrigé localement ;
- **QR scellé** : sha256 identique avant/après (VPS), qr.hpph.net inchangé, `hpp-qr` 0 restart. »

## 9. Rollback prêt

- DB backup : `/opt/backups/hpp/custom.db-pre-phase8Jfix-20261230T070049Z` (integrity ok).
- Standalone précédent (état avant fix2) : `/opt/backups/hpp/hpp-standalone-pre8Jfix-20261230T070049Z`.
- error.log pré-fix2d : `/opt/HPP-APP/logs/error.log-pre-fix2d-*` (archivé).
- Procédure : `/opt/backups/hpp/ROLLBACK_8J_FIX.md` (mv standalone + `.restore` DB + pm2 restart).

## 10. Verdict

**GO PRODUCTION FINALE phase8J-fix2 : ✅** (déployé 2026-12-30 07:18 UTC, smoke 31/31, assets
complets, sécurisé, non-régressif). Reste : assets §1.2 direction, device tests réels,
monitoring/uptime, rotations `VPS_PASS` / `NVIDIA_API_KEY` / token GitHub sous 24 h.
