# PHASE 8J — POST-MORTEM AUDIT

Date : 2026-12-30 (UTC) · Périmètre : production `https://hpph.net` · Méthode : lecture seule
(curl, SSH VPS, tarball listings, git) · Aucune modification effectuée pendant cette phase.

## 1. Résumé exécutif

- **Cause racine CSS (confirmée, preuve à l'appui)** : le tarball du déploiement « sécurité » du
  2026-12-30 (`hpp-phase8J-sec-20261230T003355Z-standalone.tar.gz`) ne contenait **AUCUN fichier
  statique** (`next-prod/static/` : **0 fichier** dans le tarball, **0** dans le standalone déployé).
  Le build a été lancé avec `next build` seul au lieu du pipeline canonique
  `deploy-vps/build-standalone.sh` (étapes [3/6] static → standalone et [4/6] public → standalone,
  leçons INC-2/2bis). Résultat : **13/17 assets référencés par `/` en 404** (11 chunks JS, le CSS
  principal `dfbdc8f3…css`, 2 polices Geist) → page sans style (Times serif), sans hydratation.
  4 assets semblaient « 200 » : il s'agissait du **cache Cloudflare** (`cf-cache-status: HIT`,
  `immutable max-age=1 an`) hérité du déploiement précédent — masquage partiel et temporaire
  (le CSS `7af0e173…` est repassé en `404 BYPASS` quelques minutes plus tard).
- **Cause racine « contenu marketing » (demande n°2)** : **pas une régression** — le contenu décrit
  (« Votre cargaison, sous contrôle, de Kinshasa au monde », « 15+ pays desservis », « 500+ colis par
  an », « 24/7 », bloc « Espace HPP » + formulaire) est celui de **`/login`** (design 8J approuvé par
  la direction : « Login split desktop (brand gauche / form droite) ✅ À garder »). Sans CSS, le
  panneau brand `hidden lg:flex` devient visible sur mobile et la page empile aside + formulaire →
  l'impression d'une « landing marketing + login collé ». `hpph.net/` lui-même ne contient **0
  contenu marketing** (grep) et pointe 2 fois vers `/login?tab=…`.
- **Impact utilisateur** : hpph.net illisible/non fonctionnel (CSS + JS + polices 404 → pas
  d'hydratation, pas de navigation), sur toutes les pages. `qr.hpph.net` intact.
- **Gravité** : **critique** (site principal hors service visuellement) · cause = packaging de
  déploiement, **pas** le code applicatif ni le SW v3.

## 2. Preuves CSS (curl serveur)

| URL / test | Résultat | Interprétation |
| --- | --- | --- |
| `curl -sI https://hpph.net/` | `200`, `content-type: text/html`, `cache-control: private, no-cache, no-store` | HTML servi normalement |
| `<link rel=stylesheet>` dans le HTML | 2 présents (`7af0e173…css`, `dfbdc8f3…css`) | le HTML référence bien le CSS |
| `GET /_next/static/css/7af0e173cf372ed8.css` | 404 (`BYPASS`) — était 200 (`HIT`) quelques minutes avant | origine = **404** ; le 200 venait du cache Cloudflare |
| `GET /_next/static/chunks/2cf85b808ab6c33b.js` | **404** | chunk absent du standalone |
| Bilan des 17 assets référencés par `/` | **4 × 200 (tous `cf-cache-status: HIT`)**, **13 × 404** (11 js, 1 css, 2 woff2) | le standalone déployé n'a pas de `static/` |
| Assets de `/login` | **4/18** en 200, 14 en 404 | même cause partout |
| `curl -sI /manifest.webmanifest` | 200 | `public/` présent dans le standalone |
| VPS `ls /opt/HPP-APP/.next/standalone/.next-prod/` | BUILD_ID, manifests, `server/`, `cache/`, `node_modules/` — **pas de `static/`** | confirmation filesystem |
| VPS `tar -tzf hpp-phase8J-sec-…tar.gz \| grep -c 'next-prod/static/'` | **0** | le tarball scellé n'a jamais contenu le CSS/JS |
| Backup du déploiement précédent (`hpp-standalone-pre8Jfix-20261230T004429Z`) | `static/` = 5,0 MB, 128 chunks | l'ancien packaging était complet |
| Navigateur (localStorage/SW v3, prod) | SW v3 actif, **0 HTML/chemin privé en cache** (`sw-prod-check.js` 5/5) | le SW n'explique pas la panne |

## 3. Preuves contenu (grep HTML)

| Grep sur `https://hpph.net/` | Résultat | Attendu | Verdict |
| --- | --- | --- | --- |
| `cargaison\|500+\|15+\|24/7\|pays desservis\|Guangzhou\|Demander un devis` | **0 occurrence** | 0 | ✅ conforme |
| `href="/login…"` | `1 × /login?tab=client`, `1 × /login?tab=staff` | ≥ 2 | ✅ conforme |
| `href="https://qr.hpph.net"` (`target="_blank"`, `noopener`) | présent | présent | ✅ conforme |
| `Espace Client` / `Espace Équipe HPP` | présents (2 cartes) | présents | ✅ conforme |
| `/login` : `cargaison…\|15+\|500+\|24/7` | **1 bloc (panneau brand)** | — (design 8J approuvé, « à garder ») | hors périmètre du correctif |

Le « contenu marketing » de la capture est donc **la page /login rendue sans CSS** (panneau brand
desktop devenu visible sur mobile) — même cause racine (CSS 404), pas une régression de contenu.

## 4. Diff git depuis `phase8J-rc2`

```
git diff phase8J-rc2..HEAD --stat        → 5 commits : 2× docs 8J-fix, fix landing (53 f),
                                           fix sécurité (9 f), docs sécurité
git diff phase8J-rc2..HEAD -- src/app/page.tsx   → landing marketing → page d'entrée (2 cartes)
git diff phase8J-rc2..HEAD -- src/app/layout.tsx → import './globals.css' INTACT (ligne 2) ;
                                                   seules les metadata (description/keywords) changent
git diff phase8J-rc2..HEAD -- public/sw.js       → v2 → v3 (politique cache, purge logout)
git diff phase8J-rc2..HEAD -- src/middleware.ts src/app/gestion src/app/portail → gardes + no-store
```

Aucun diff ne touche au CSS : `globals.css` est importé (il est compilé dans les chunks), les
tokens navy/red sont dans `globals.css`. **Le code n'est pas en cause.**

## 5. Analyse SW v3

- Intercepte : assets statiques (stale-while-revalidate) et GET JSON `/api/portail` (network-first).
  Ne met **jamais** en cache : navigations (`request.mode === 'navigate'`), `/gestion`, `/portail`,
  `/api/gestion` ; purge **tous** les caches à toute requête `/api/auth/*/logout` ; purge le cache
  `hpp-sw-v2` à l'activation (vérifié en prod : `sw-prod-check.js` → `cacheKeys: ["hpp-sw-v3"]`).
- **Le SW n'est pas impliqué dans la panne** : les 404 se produisent en `curl` pur (aucun SW),
  y compris sur le premier chargement d'un navigateur neuf. Par ailleurs, un appareil encore sur
  v2 aurait pu servir des chunks périmés depuis son cache — v3 supprime ces caches à l'activation.
- Amélioration possible (non bloquante) : expliciter `css|js` dans `isStaticAsset` (aujourd'hui
  couverts par le préfixe `/_next/static/`).

## 6. Comparaison avec l'état de référence

| État | `static/` dans le standalone | Constat |
| --- | --- | --- |
| **8I** (backup `hpp-standalone-pre8J-20261229T135252Z`) | **18 MB / 528 chunks** | hpph.net/ était stylé et fonctionnel |
| **8J landing** (backup `hpp-standalone-pre8Jfix-20261230T004429Z`, tarball 8J-fix) | 5 MB / 128 chunks (146 fichiers dans le tarball) | stylé et fonctionnel (captures 23/23 du 2026-12-29) |
| **8J sécurité** (tarball `hpp-phase8J-sec-…`) | **0 fichier** | régression = packaging du déploiement sécurité |

Le design 8J (navy/red, dark mode, sidebar, dashboard 9 KPI, login split) est **préservé dans le
code** ; seule la livraison des assets a régressé. La page d'entrée minimale de `hpph.net/`
(Option B) était conforme avant la panne (captures + `shoot-prod-entry.js` 23/23) et le reste côté
HTML — c'est uniquement le CSS/JS qui manque.

## 7. Causes racines classées

1. **Confirmée (critique)** — packaging : build `next build` direct au lieu de
   `build-standalone.sh` → tarball sans `static/` → swap → assets 404.
2. **Aggravante (confirmée)** — smoke de déploiement insuffisant : aucun contrôle « les assets
   référencés par `/` répondent 200 » (le check favicon ne couvre pas `/next/static/*`) ; le cache
   Cloudflare `immutable` a masqué 4 URLs et retardé la détection.
3. **Écartée** — SW v3 : 404 identiques sans SW ; politique v3 vérifiée en prod.
4. **Écartée** — régression de contenu : `/` conforme (grep) ; le contenu décrit est `/login` sans CSS.

## 8. Plan de correction précis (Phase 2)

1. Rebuild canonique : `bash deploy-vps/build-standalone.sh phase8J-sec2` (build + vérification
   distDir INC-2bis + copie `static/` → standalone + copie `public/` + tarball + sha256).
2. Renommer l'artefact `hpp-phase8J-sec2-<ts>-standalone.tar.gz` ; vérifier
   `tar -tzf … | grep -c 'next-prod/static/'` ≥ 100 (garde artefact, à ajouter au script).
3. Renforcer `scripts/phase8J-fix-deploy.sh` : smoke +2 → **31 points** :
   - check_30 « complétude statique » : extraire du HTML de `/` les URLs `/_next/static/…` et
     exiger **200** pour chacune (CSS, JS, polices) — ce contrôle aurait détecté la panne ;
   - check_31 : la police Geist (`/_next/static/media/*.woff2`) répond 200 `font/woff2`.
4. Aucune modification applicative (code `src/` gelé) ; `/`, `/login`, SW v3, gardes, no-store :
   inchangés (non-négociables respectés).
5. Tests locaux complets (tsc, lint, vitest 441, playwright 36, bundle, captures stylées light/dark,
   mobile/desktop, SW activé) puis commit + push + tag `phase8J-fix2-<ts>`.

## 9. Critères de validation post-correction (Phase 3)

- Tous les assets référencés par `/` **et** `/login` : 200 (serveur, `cf-cache-status: BYPASS|MISS`,
  pas seulement HIT Cloudflare).
- Captures navigateur prod : Geist Sans (pas Times), cartes navy/red, boutons stylés, dark mode OK,
  mobile 390×844 + desktop 1440×900.
- Contenu `/` : 0 marketing, 2 cartes, 2 liens `/login?tab=`, lien qr.hpph.net.
- Navigation : clic Client → `/login?tab=client` (onglet présélectionné), clic Équipe → `/login?tab=staff`,
  lien qr → nouvel onglet, sessions → redirects (vérifié local), `/gestion/dashboard` et
  `/portail/home` sans cookie → 307, APIs → 401.
- SW v3 : 0 page privée en cache, purge au logout ; après navigation `/` stylée en navigation privée.
- Non-régression : Vitest 441/441, Playwright 36/36, TSC 0, Lint 0, bundle `/` et `/login` ≤ 250 KB,
  QR scellé `20232949…16a3f6f3`, qr.hpph.net sha256 identique, error.log 0, NVIDIA/VAPID présents.

## 10. Verdict

**GO pour la Phase 2** (correction packaging + renforcement smoke, aucun changement applicatif) —
production actuellement dégradée sur toutes les pages ; rollback possible à tout moment
(`hpp-standalone-pre8Jfix-20261230T004429Z` + `ROLLBACK_8J_FIX.md`), mais il ne résoudrait pas la
cause (le packaging canonique est la seule correction).
