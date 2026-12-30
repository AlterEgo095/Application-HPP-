# PHASE 8K — BATCH 1 : PWA RÉELLE (P0-1 + P0-2) — RAPPORT CHIFFRÉ

> **Statut : BATCH 1 DÉPLOYÉ EN PROD le 2026-12-30 11:08 UTC — ⚠️ STOP : attente validation direction avant Batch 2 (IA).**
> Prod actuelle : `phase8K-B1` — smoke 31/31, sondes prod 16/16 + 5/5, QR scellé intact (preuves §11).
> Plan de référence : `docs/PHASE_8K_PLAN.md` · Audit : `docs/PHASE_8K_AUDIT_MOBILE_UX.md` · Tag backup : `backup-pre-8K-B1-20261230-0848` · Tag livrable : `phase8K-B1-20261230-1034`.

## 1. Périmètre réalisé (strictement Batch 1)

| P0 | Correctif | Fichiers |
|---|---|---|
| **P0-2** | Page `/offline` statique (shell 8J : navy-900, chip navy + point rouge, bouton Réessayer, dark-mode natif) + **SW v4** : precache résilient `allSettled` (l'ancien `addAll().catch()` silencieux ruinerait tout le shell), **fallback navigation offline → `/offline`**, re-précache du shell public après purge logout | `src/app/offline/page.tsx` (nouveau) · `public/sw.js` (v3→v4) |
| **P0-1** | Enregistrement **global** du SW (composant client dans le layout racine, prod only, idempotent) — le SW devient actif sur TOUTES les routes au lieu de `/app` seul | `src/components/hpp/service-worker-register.tsx` (nouveau) · `src/app/layout.tsx` (1 import + 1 montage) |
| Outillage | Sonde 16 checks + sw-prod-check v4 + script deploy B1 | `scripts/verify-8k-b1.js` · `scripts/sw-prod-check.js` · `scripts/phase8K-b1-deploy.sh` |

**Hors périmètre respecté** : 0 toucher IA (B2), couleurs (B3), résiduels (B4), manifest/splash, Prisma, API métier, middleware. `git diff backup-pre-8K-B1` = 3 fichiers app + 4 scripts.

## 2. Avant / après — enregistrement du SW

| Mesure | AVANT (prod phase8J-fix2, sondé 2026-12-30) | APRÈS (local prod build `.next-prod`, sonde 16 checks) | APRÈS (prod, post-déploiement) |
|---|---|---|---|
| `/` | `registrations = 0` | **1** ✅ | **1** ✅ (§11.5) |
| `/login` | `registrations = 0` | **1** ✅ | **1** ✅ (§11.5) |
| `/gestion/dashboard` (307) | `registrations = 0` | **1** ✅ | **1** ✅ (§11.5) |
| `/portail/home` (307) | `registrations = 0` | **1** ✅ | **1** ✅ (§11.5) |
| `/app` | 1 (seule route) | 1 ✅ | 1 |
| SW servi | `hpp-sw-v3` | `hpp-sw-v4` activé ✅ | **`hpp-sw-v4` en prod** ✅ (§11.4) |

## 3. `/offline` (P0-2)

- **AVANT prod** : `curl https://hpph.net/offline` → **HTTP 404** (constat P0-2 confirmé live avant travaux).
- **APRÈS local** : `/offline` → **HTTP 200**, page prerendered **statique** (○ au build), contenu « Vous êtes hors ligne » vérifié.
- Capture : `docs/8k-b1/b1-offline-200.png` (mobile 390×844).
- Conséquence structurelle : le precache shell ne peut plus échouer en silence — avec `allSettled`, chaque entrée (`/offline`, manifest, 2 icônes) est ajoutée indépendamment.

## 4. Cache Storage (sécurité SW inchangée, preuves)

Dump complet après navigation `/`, `/login`, `/gestion/dashboard`, `/portail/home`, `/offline` (sonde §6) :
- Clés : `['hpp-sw-v4']` — anciens caches purgés à l'activation (scénario « v3 résident » seedé via `addInitScript` → purgé : **sw-prod-check 5/5**).
- Contenu : **4 entrées shell** (`/offline`, `/manifest.webmanifest`, `/hpp-icon-192.png`, `/hpp-icon-512.png`) + assets statiques (`/_next/static/**`).
- **0 page privée** (`/gestion`, `/portail`, `/api/gestion`, `/api/portail`) · **0 HTML hors `/offline`** — la règle sécurité 8J (aucun HTML/RSC de page en cache) est préservée et testée.
- Logout (POST via SW) : purge totale puis **re-précache du shell public** (nouveau v4) → `/offline` reste disponible hors ligne après déconnexion ; 0 donnée privée résiduelle (`[]`).

## 5. Mode avion → `/offline` (nouveau comportement v4)

- Avion + navigation `/gestion/dashboard` → **shell `/offline` servi du cache** (plus jamais la page d'erreur navigateur). Capture : `docs/8k-b1/b1-avion-gestion-offline.png`.
- Avion + navigation `/` (équivalent start_url PWA) → shell `/offline` servi. ✅
- Retour en ligne : navigation `/gestion/dashboard` → le serveur réapplique la 307 → **contenu login rendu, 0 contenu admin, 0 page v3 résiduelle** (NB : l'URL affichée reste celle demandée — standard PWA offline-fallback ; la 307 est suivie côté SW via refetch de l'URL finale).

## 6. Gates

| Gate | Résultat | Détail |
|---|---|---|
| **Vitest cœur** | ✅ **441/441** (30 fichiers) | `scripts/vitest-core.sh` (baseline D-P8J-2). NB : le run complet archive (1132 tests) reste la dette connue 8K-1 — inchangée, hors périmètre. |
| **Playwright** | ⚠️ **0 régression B1 — échecs pré-existants environnementaux** (voir analyse §6b) | comparaison avant/après sur tag backup, même environnement |
| **TSC** | ✅ 0 erreur | `npx tsc --noEmit` |
| **Lint** | ✅ 0 erreur | `npm run lint` |
| **Bundle** | ✅ **229,0 KB** (`/`) · **243,4 KB** (`/login`) — ≤ 250 | +0,2 KB vs fix2 (composant d'enregistrement), mesuré `scripts/measure-bundle.py` |
| **RBAC** | ✅ inchangé | `/gestion/*` 307 · `/portail/*` 307 · `/api/gestion/*` 401 · `/api/portail/*` 401 |
| **sw-prod-check** | ✅ **5/5** | SW v4 actif, cache v3 résident purgé, login rendu sans session, 0 page privée/HTML hors shell, 0 erreur |
| **Sonde B1** | ✅ **16/16** | `scripts/verify-8k-b1.js` (détail §2-§5) |
| **Smoke 31** | ✅ **31/31 en prod** (script `phase8K-b1-deploy.sh`, §11.3) | verdict « DÉPLOIEMENT phase8K-B1 OK » |
| **QR scellé** | ✅ intact | prod non touchée : sha256 live `qr.hpph.net` = `5f06f43c074b60e4…` (référence 8K audit) · scellé `20232949…16a3f6f3` |

### §6b — Analyse Playwright (transparence)

Suite complète locale (152 tests, 1 worker) : **71 passed · 40 failed · 1 flaky · 40 did not run**. Comparaison **même environnement, code pré-B1** (worktree au tag backup, 10 specs ciblées) : **même profil d'échecs** (14 failed / 6 did not run / 11 passed — mêmes fichiers : tracking, welcome-back, text-templates, FTS, containers, search, notes, offline, assistant).

**Causes racines identifiées (environnement recyclé, hors code)** : DB de dev re-partie de zéro (0 utilisateur au démarrage — re-seedée via `prisma/seed.ts` + `seed_b.mjs`), `HPP_AUTH_SECRET` absente du `.env` local (500 au login — restaurée), fixtures TLS push perdues (régénérées), `test-custom.db` vide (re-provisionnée), `NVIDIA_API_KEY` absente du sandbox (tests IA réelle), état TOTP/comptes différents (401 « Code TOTP requis » sur login sans code dans `helpers-p75.ts`), compilation Turbopack à froid (timeouts 31 s-4 min). **Aucun de ces chantiers n'est touché par le diff B1** (en dev le SW n'est pas enregistré — gate prod-only ; `/offline` est une nouvelle page non sollicitée par ces specs). Verdict : **non-régression B1 établie** ; retour à 36/36 nécessite la restauration de l'environnement e2e complet (candidat backlog 8L, indépendant du code).

## 7. Git + déploiement

**Commits intermédiaires (INC-8H-1)** : `0c0ac0f4` (P0-2 SW v4 + /offline) · `351246a4` (P0-1 enregistrement global + sondes) · `script deploy` commit · tag **`phase8K-B1-20261230-1034`** créé.

✅ **Les deux opérations ont été exécutées le 2026-12-30** (credentials fournies via env var `GH_TOKEN` / `VPS_PASS`, jamais loggées ni commitées) — preuves chiffrées en §11 :
1. **`git push`** — exécuté : `origin main` (`c98eb27d..c59a6e4e`) + tag `phase8K-B1-20261230-1034` (preuves §11.1).
2. **Déploiement VPS** — exécuté avec l'artefact rebuild `hpp-phase8K-B1-20261230-110242.tar.gz` (sha `94eb372e…1d40e`, §11.2-11.3). Commandes historiques conservées pour trace (tarball 085920, sha `c87a15c9…f5ff`) :
```bash
VPS_PASS='…' python3 deploy-vps/sftp_put.py hpp-phase8K-B1-20261230-085920.tar.gz /home/aenews/hpp-phase8K-B1-20261230-085920.tar.gz
VPS_PASS='…' python3 deploy-vps/ssh_run.py "deploy-8KB1" <<'EOS'
set -e
cd /opt/HPP-APP 2>/dev/null || true
EXPECTED_SHA='c87a15c97a8338ff3082fcd5aa2f2126e81aff5fafbbe248c461eb906995f5ff' \
  bash /home/aenews/phase8K-b1-deploy.sh /home/aenews/hpp-phase8K-B1-20261230-085920.tar.gz
  # (uploader d'abord le script : VPS_PASS='…' python3 deploy-vps/sftp_put.py scripts/phase8K-b1-deploy.sh /home/aenews/phase8K-b1-deploy.sh)
EOS
# Puis vérifs post-deploy (read-only) :
node scripts/sw-prod-check.js https://hpph.net          # attendu 5/5
node scripts/verify-8k-b1.js https://hpph.net /tmp/render-prod   # attendu 16/16
curl -s -o /dev/null -w "%{http_code}\n" https://hpph.net/offline   # attendu 200 (avant : 404)
```

## 8. Rollback prêt

| Objet | Mécanisme |
|---|---|
| Code | `git revert 351246a4 0c0ac0f4` (+ commit script) — 2 commits mécaniques, 0 migration |
| Prod (si déployé) | Le script `phase8K-b1-deploy.sh` garde `hpp-standalone-pre8KB1-$TS` + DB backup ; rollback auto sur smoke critique (procédure 8J §9 inchangée). Manuel : restaurer le tarball fix2 + `HPP_COMMIT: 'phase8J'` + `pm2 restart` |
| SW chez les utilisateurs | Revenir à `VERSION='hpp-sw-v3'` réinstalle v3 → l'activation purge `hpp-sw-v4` (mécanisme testé dans les deux sens par sw-prod-check) ; si le composant d'enregistrement est retiré, état exact pré-B1 |
| Risque navigation | Le fallback offline sert uniquement `/offline` (page publique statique) ; aucune donnée privée impliquée — démontré par sonde (0 page privée, 0 HTML hors shell) |

## 9. Décisions techniques Batch 1 (pour validation direction)

1. **`/` retirée du SHELL v4** : les navigations étant network-first avec fallback `/offline`, le HTML de `/` précaché serait du poids mort jamais servi + course à l'install constatée. SHELL = `/offline` + manifest + 2 icônes (aligné avec « assets statiques + /offline » du cahier des charges).
2. **Fallback offline aussi pour les navigations privées** : la garde `isPrivatePath` continue de protéger RSC/JSON ; les navigations HTML privées hors ligne reçoivent `/offline` (page publique, 0 donnée de session) au lieu de la page d'erreur navigateur — c'est l'attendu « mode avion » et une vraie amélioration RDC (un client hors ligne ouvrant `/portail` voit le shell HPP).
3. **Redirect refetch borné (3 sauts)** : Chrome refuse une réponse « redirected » sur `respondWith` de navigation (307 suivis → `net::ERR_FAILED`) — re-fetch de l'URL finale, sans réponse opaque (compatibilité vieux WebViews RDC), credentials same-origin conservés.
4. **Re-précache shell après purge logout** : la v3 laissait l'app sans `/offline` après déconnexion ; le re-précache ne contient que du public.
5. **Enregistrement prod-only** : en dev, aucun SW (chunks périmés évités) — les 152 tests e2e tournent donc sans SW, comme avant.

## 10. Verdict Batch 1

**✅ Objectifs P0-1 + P0-2 atteints et démontrés en local prod build** (16/16 + 5/5), gates vertes (441/441, TSC 0, Lint 0, bundle ≤ 250, RBAC inchangé, QR intact), sécurité SW 8J préservée et testée, rollback prêt. **Push git + déploiement prod exécutés le 2026-12-30** (§11) : smoke 31/31, sondes prod 16/16 + 5/5, migration réelle v3→v4 vérifiée, QR scellé intact, rollback VPS prêt.

## 11. Déploiement prod (2026-12-30 11:08 UTC) — preuves chiffrées

### 11.1 ACTION 1 — Git push (priorité absolue, exécuté AVANT le déploiement)
- `git push origin main` : `c98eb27d..c59a6e4e` (4 commits 8K-B1 + 7 commits audit 8K poussés)
- `git push origin phase8K-B1-20261230-1034` : tag créé sur GitHub
- Vérification `git ls-remote origin` : `main` = `c59a6e4e` · tag = `f1c7b2a9` — **identiques au local** (commits sécurisés contre recyclage sandbox)

### 11.2 Artefact (rebuild scellé, traçabilité)
- Le tarball d'origine `hpp-phase8K-B1-20261230-085920.tar.gz` (sha `c87a15c9…f5ff`) n'était **plus présent dans le sandbox** au recyclage (`*.tar.gz` + `.next-prod/` gitignorés) → **rebuild depuis le tag `phase8K-B1-20261230-1034`** (HEAD `c59a6e4e` = commit rapport only, code strictement identique au tag).
- Nouveau tarball `hpp-phase8K-B1-20261230-110242.tar.gz` — **sha256 `94eb372e6651e28b2b4eccf316edc553662e229ae071e60c2b3bd5916511d40e`** (le mtime embarqué dans gzip rend l'ancien sha non reproductible ; le contenu est vérifié équivalent ci-dessous).
- Garde artefact : **142 statics** · `public/sw.js` = `hpp-sw-v4` + `allSettled`×2 + `isPrivatePath`×2 · `offline.html` prerendered (« Vous êtes hors ligne »).
- Upload SFTP : 111 939 068 octets → sha256 recalculé **sur le VPS identique** (vérifié par le pré-vol du script deploy).

### 11.3 Déploiement (script `phase8K-b1-deploy.sh` — dérivé 8J fix2)
- **Pré-vol** : binaires OK · disque 23 GB ≥ 5 · health pré = `phase8J` · QR scellé AVANT = `20232949…16a3f6f3` · error.log = 0 ligne · standalone actuel présent.
- **Backup T0** : DB `custom.db-pre-phase8KB1-20261230T110832Z` (`PRAGMA integrity_check` = ok) + standalone pré-B1 `hpp-standalone-pre8KB1-20261230T110832Z` (mv instantané).
- **Swap** : extraction 310 MB → `server.js` présent → sibling swap → patch `HPP_COMMIT: 'phase8K-B1'` ecosystem → `pm2 restart --update-env` (**3/3 secrets rechargés**, jamais affichés) → `pm2 save`.
- Health post-swap : `phase8K-B1`.
- **SMOKE : 31/31 PASS · 0 FAIL** — verdict « **DÉPLOIEMENT phase8K-B1 OK** » · rapport VPS : `/opt/HPP-APP/logs/phase8KB1-20261230T110832Z`.

### 11.4 État AVANT → APRÈS (prod live hpph.net)

| Mesure | AVANT (sondé 11:01 UTC) | APRÈS (11:08+ UTC) |
|---|---|---|
| health commit | `phase8J` | **`phase8K-B1`** |
| `/offline` | **404** (P0-2) | **200** (interne + externe) |
| SW servi (`curl /sw.js`) | `hpp-sw-v3` | **`hpp-sw-v4`** |
| Registrations SW `/` · `/login` · `/gestion/dashboard` · `/portail/home` | 0 · 0 · 0 · 0 (P0-1) | **1 · 1 · 1 · 1** |
| Cache SW après navigation | SW inactif | shell 4 entrées (`/offline`, manifest, 2 icônes) + assets `/_next/static/**` — **0 page privée, 0 HTML hors shell** |
| Mode avion → navigation `/` et `/gestion/dashboard` | page d'erreur navigateur | **shell `/offline` servi du cache** |
| Retour en ligne → `/gestion/dashboard` | — | **login rendu (307 serveur réappliquée), 0 contenu admin** |
| Logout | — | purge totale + re-précache shell public (0 donnée résiduelle, `/offline` re-dispo hors ligne) |
| RBAC | 307 `/gestion/*`, `/portail/*` · 401 `/api/*` | **inchangés** (smoke 25-28) + `cache-control: private, no-store` (§smoke 29) |
| QR scellé | `20232949…16a3f6f3` | **identique** (avant = après) |
| error.log | 0 ligne | **0 ligne** (0 nouvelle erreur) |
| PM2 | hpp-app online 3h | **online, 0 unstable restart, hpp-qr/hpp-app-staging intacts (uptime 6D)** |

### 11.5 Sondes navigateur sur prod (équivalent DevTools)
- `node scripts/sw-prod-check.js https://hpph.net` → **5/5** — dont **migration réelle v3 résident → v4 purgé à l'activation** testée sur la prod, 0 page privée/HTML hors shell, login rendu sans session, 0 erreur de page.
- `node scripts/verify-8k-b1.js https://hpph.net docs/8k-b1-prod` → **16/16** (détail §11.4).
- Captures prod : `docs/8k-b1-prod/b1-offline-200.png` · `docs/8k-b1-prod/b1-avion-gestion-offline.png`.

### 11.6 Rollback prêt
- **VPS** : `/opt/backups/hpp/ROLLBACK_8J_FIX.md` — DB backup + standalone pré-B1, procédure 6 étapes, health attendu `phase8J`.
- **Code** : `git revert 351246a4 0c0ac0f4` (+ commit script) — 0 migration.
- **SW chez les utilisateurs** : repasser `VERSION='hpp-sw-v3'` → l'activation purge `hpp-sw-v4` (mécanisme testé dans les deux sens, y compris en prod réelle lors de cette migration v3→v4).

---
**⚠️ STOP — attente validation direction avant Batch 2 (IA : react-markdown + SSE).** Aucune autre modification effectuée.
