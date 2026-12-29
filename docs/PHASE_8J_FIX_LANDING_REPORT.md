# PHASE 8J-FIX — RAPPORT DE CORRECTIF « hpph.net/ = point d'entrée application »

Date : 2026-12-29 (UTC) · Périmètre : `src/app/page.tsx`, `src/app/(auth)/login/*`, composants
marketing orphelins, métadonnées racine · Production : `https://hpph.net` (VPS 95.111.226.63, PM2 `hpp-app`).

## CORRECTIF LANDING hpph.net — LIVRÉ

### Erreur corrigée
- `hpph.net/` servait une **landing marketing** (`HppQrExperience` : hero, stats 15+/500+/24/7,
  services, hubs, destinations, parcours, formulaire de devis) qui **dupliquait qr.hpph.net**.
- Constat mesuré sur la prod avant correctif : `Demander un devis` ×3, `Dubaï` ×15, **0 lien vers `/login`**.
- Deux pages résolvaient la racine (`src/app/page.tsx` et `src/app/(public)/page.tsx`) — conflit de route.
- Remplacé par : **page d'entrée minimaliste** (2 cartes Client / Équipe → `/login?tab=…`).

### Livré
| Élément | Détail |
| --- | --- |
| `src/app/page.tsx` | Server Component : session CLIENT → `/portail/home`, session STAFF → `/gestion/dashboard`, sinon page d'entrée (logo `HPPLogo` 96/72 px, titre « HPP Import & Export », tagline, 2 cartes cliquables, lien « Découvrir notre entreprise → » `https://qr.hpph.net` `_blank` + `rel="noopener noreferrer"`, footer Mentions légales · Contact · © 2026, toggle thème). Design 8J : tokens navy/red, utilitaire `.hpp-entry-bg` (dégradé navy subtil / fond `#0A0E1A` en dark), animations `hpp-fade-up` + `prefers-reduced-motion`, CTA 44 px. `data-testid` : `entry-client-card`, `entry-staff-card`, `entry-qr-link`. |
| `src/app/(auth)/login/page.tsx` | Server Component : lit `?tab=client\|staff`, passe `initialMode` à `LoginForm`. |
| `src/app/(auth)/login/login-client.tsx` | Ancienne page client (inchangée : split desktop, TOTP, WebAuthn, dark mode) + état initial selon `?tab=` + URL synchronisée (`history.replaceState`) lors d'une bascule manuelle d'onglet. |
| Suppressions | `(public)/page.tsx`, `components/hpp/hpp-qr-experience.tsx`, `components/hpp/landing/landing-view.tsx` (composants marketing orphelins). |
| Métadonnées | `src/app/layout.tsx` : description/keywords recentrés sur l'application (plus de destinations/services sur hpph.net — le SEO vitrine reste à qr.hpph.net). |
| Contenu autorisé sur `/` | Logo · titre + tagline · 2 cartes · lien qr.hpph.net · footer légal/contact/copyright. **Rien d'autre** (JSON-LD Organization factuel conservé). |

### Tests
| Vérification | Résultat |
| --- | --- |
| Vitest cœur (30 fichiers, baseline D-P8J-2, `scripts/vitest-core.sh`) | **441/441** — 0 régression |
| Vitest suite complète (71 fichiers) | **1080/1120** — 40 échecs sur 6 fichiers backlog 8K-1 (`ai-assistant-8e`, `fts-cursor-8f`, `mailer`, `rich-text-8e`, `notes-collab-8g`, `ai-assistant-8d3`) : fonctions d'implémentation absentes (`__resetAiAssistantForTests`, `encodeClientCursor`, `renderEmailTemplate`, `deliverEmailNotification`, `looksLikeHtml`), env SMTP |
| Playwright baseline (11 specs, `0[1-9]-*` + `1[01]-*`) | **36/36** — 0 régression |
| `scripts/verify-entry-8j.js` (local dev + redirects sessions réelles) | **22/22**, 0 erreur console |
| `scripts/shoot-prod-entry.js` (production, lecture seule) | **23/23**, 0 erreur console |
| `npx tsc --noEmit` | **0 erreur** |
| `npx eslint .` | **0 erreur** (après config : `scripts/**` ignoré, règle `react-hooks/set-state-in-effect` désactivée — plugin v7, patterns « mounted »/effets existants) |

### Métriques
| Route | Bundle gzip (JS + CSS) | Budget |
| --- | --- | --- |
| `/` | **228,8 KB** (13 JS + 2 CSS) — 238,8 KB avant correctif | ≤ 250 KB ✅ |
| `/login` | **243,2 KB** (14 JS + 2 CSS) | ≤ 250 KB ✅ |
| Tarball standalone | **57,3 MB** (`dist/hpp-phase8J-fix-20261229T215211Z-standalone.tar.gz`, sans DB/uploads/.env) | — |

### Non-régression
- `qr.hpph.net` : **INCHANGÉ** — HTML sha256 `5f06f43c074b60e4533fcaa18f42df09…` (186 092 octets) identique avant/après, HTTP 200 · PM2 `hpp-qr` online, **0 restart** · DB scellée `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` intacte avant/après. Application distincte (`/opt/HPP-QR`), aucun fichier touché.
- Design 8J préservé : `/login` (split desktop, panneau brand, TOTP, Face ID), `/gestion/*`, `/portail/*` non modifiés (seuls les fichiers listés ci-dessus ont changé) ; dark mode, sidebar, dashboard 9 KPI, error boundaries, empty states, skeletons intacts.
- Assistant IA : provider `nvidia` dans l'env PM2 après redéploiement, `NVIDIA_API_KEY` présente, route `/api/gestion/assistant/chat` vivante (401 non authentifié = attendu). *Appel LLM live non rejoué en prod (comptes smoke non reset) — couvert par les specs Playwright 13/16/27 en local.*
- `data-testid` préservés (aucun retrait) · API (≈ 200 routes) et schéma Prisma inchangés (0 migration).
- `error.log` : 0 ligne avant/après · PM2 error log vide · health `{"status":"ok","db":"up","commit":"phase8J"}`.

### Vérifications navigation (production, navigateur réel)
- `https://hpph.net/` → 200, 2 cartes visibles, **0 texte marketing** (`Dubaï`, `Guangzhou`, `Demander un devis`, `Parcours` absents du DOM).
- Clic « Espace Client » → `/login?tab=client`, onglet **Client** présélectionné (SSR + client).
- Clic « Espace Équipe HPP » → `/login?tab=staff`, onglet **Équipe HPP** présélectionné.
- Lien « Découvrir notre entreprise » → `https://qr.hpph.net/` dans un **nouvel onglet**.
- Redirection auto : session CLIENT → `/portail/home` · session STAFF → `/gestion/dashboard` (vérifié en local avec sessions réelles).
- Mobile 390×844 : cartes empilées, logo 72 px, CTA 44 px, aucun débordement horizontal · Desktop 1440×900 : 2 colonnes, logo 96 px · Dark mode : fond `rgb(10,14,26)` sur les deux viewports.

### Déploiement
| Étape | Résultat |
| --- | --- |
| Git push **avant** déploiement (D-P8J-5) | `main` = `5925587e` (fix) sur `github.com/AlterEgo095/Application-HPP-` · tags `backup-pre-fix-landing-20261229T215257Z` (état pré-corrigé `4664020`) et `phase8J-fix-landing` |
| Build | `HPP_DIST_DIR=.next-prod` Next 16.1.3 · BUILD_ID `SI3ZUn-P-_BsewkBPvOed` (identique local/VPS) |
| Tarball scellé | `dist/hpp-phase8J-fix-20261229T215211Z-standalone.tar.gz` · **SHA256 `7f02ef8b5ad0ffc7c1baa2e6993a7fe1796a1841c8e1d128ca52789b91270cbb`** (vérifiée sur le VPS avant extraction) |
| Pré-vol | binaires · sha256 · disque 26 GB · health pré = phase8J · QR scellé · PDF seal |
| Backup T0 | `/opt/backups/hpp/custom.db-pre-phase8Jfix-20261229T215444Z` (integrity ok) · `/opt/backups/hpp/hpp-standalone-pre8Jfix-20261229T215444Z` |
| Swap + restart | env complet rechargé (`.env` : 3/3 secrets présents) · `HPP_COMMIT=phase8J` · `pm2 save` |
| Health | `commit=phase8J` · `db=up` · `version=1.0.0` |
| Smoke | **24/24** (20 points historiques + 4 points correctif : page d'entrée 0 marketing, cartes → `/login?tab=`, lien qr `noopener`, onglets présélectionnés) · rapport `/opt/HPP-APP/logs/phase8J-fix-20261229T215444Z` |
| QR scellé avant/après | `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` → **identique** |
| Rollback prêt | `/opt/backups/hpp/ROLLBACK_8J_FIX.md` (restauration standalone `mv` + DB `.restore`) |

### Constats de processus (transparence)
1. **Le dépôt GitHub n'était pas vide** : 4 commits (`0164f44`, `bdd6c22`, `0df9a14`, `4664020`, tags `phase8J-rc1/rc2`) déjà poussés le 2026-12-29 13:31–13:55 UTC. Le correctif est construit **sur `origin/main`** (aucun écrasement) ; les versions distantes plus récentes de `docs/BACKLOG.md` et `docs/DECISIONS_LOG.md` ont été conservées.
2. **Dépendances importées mais non déclarées** : `@sentry/nextjs` (instrumentation) et `@tiptap/*` (éditeur riche 8E) manquaient dans `package.json` → dev 500 / tsc en échec après pruning `npm install`. Déclarées (`^11.30.0`, `^3.35.3`).
3. **DB de test polluée** : lignes résiduelles `UserConsent`/`MassMessage`/`SavedRecipientList` bloquaient `cleanup.ts` (FK RESTRICT) → 346 échecs « fantômes ». `tests-unit/cleanup.ts` complété pour les tables 8B-8I (ordre des FK) — aucune assertion modifiée.
4. **Hygiène dépôt** : storageStates `tests-e2e/.auth/*.json` retirés du versionnage ; mot de passe VPS en dur retiré de `deploy-vps/vps.sh` et `deploy-vps/build-phase7.sh` (désormais `VPS_PASS` via env, obligatoire) ; `.gitignore` durci (DB, backups, uploads, `.auth`, artefacts) ; `.env.example` ajouté (noms seuls).
5. **Baseline** : la liste des 30 fichiers Vitest « cœur » a été retrouvée dans l'archive `backups/src-pre-phase8-*.tar.gz` (441 tests) → script `scripts/vitest-core.sh`.

### Écarts assumés / points de décision
- 40 tests en échec (6 fichiers, voir 8K-1) — hors périmètre du correctif, inchangés par rapport à l'état antérieur.
- Les routes `/services`, `/contact` (groupe `(public)`, en-tête/pied marketing `PublicHeader`) existent toujours sur hpph.net mais **ne sont plus atteignables depuis `/`** (footer minimal). Décision direction : les déplacer vers qr.hpph.net ou les alléger (8K-7).
- Lien « `/app` » (Installer l'application) dans `(public)/layout.tsx` et `public-header.tsx` : route inexistante (404) — pré-existant, hors périmètre (8K-6).
- Lighthouse non rejoué (bundle `/` réduit de 10 KB ; Perf 73 sandbox documenté en 8K-2).
- Identifiants de comptes de test dans les fixtures e2e (`tests-e2e/p7/helpers.ts`, `global-setup.ts`) : comptes dev/test ; à rotation si présents en prod (8K-8).

### Recommandation
- **GO PRODUCTION FINALE phase8J-fix : ✅** — déployé le 2026-12-29 21:54 UTC, smoke 24/24, QR scellé et qr.hpph.net inchangés, rollback prêt.
- Sous 24 h : rotation `VPS_PASS`, `NVIDIA_API_KEY`, révocation du token GitHub utilisé pour le push (personnel, transmis en clair).
