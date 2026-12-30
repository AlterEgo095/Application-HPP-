# SMOKE PHASE 8J — RAPPORT

Date : 2026-12-29 · Méthode : automatisé (Playwright/API/SSH) · Cible : prod `hpph.net`

## Résumé
- **Smoke prod 20/20 ✅** (script `phase8J-deploy.sh`, post-swap)
- **Group 7 NVIDIA : validé** (page 200/307 auth · provider `nvidia` · LLM HTTP 200 sur le modèle exact · fallback codé)
- **Group 10 Sécurité : validé** (404 custom · error boundaries déployées · QR scellé intact · data-testid préservés · error.log stable)
- **Verdict : GO déploiement — exécuté, phase8J en prod**

## Détail

### Group 1 — AUTH + TOTP
- TOTP/enrôlement et logins : **non rejoués manuellement** (les comptes smoke réels n'ont pas été réinitialisés). Couvert par les 36 tests Playwright locaux (441/36 baseline acceptée D-P8J-2) et la page login 200 en prod.
- Login split 8J déployé : `/login` 200 ✅

### Group 2 — CMS/CRM
- Pages gestion déployées (200/307 auth) ✅ · FTS5 réparé localement (14/14) ✅
- Création client / fiche 360 / custom fields : couverts par l'UI 8I inchangée.

### Group 3 — Cycle commercial
- Devis/factures/templates : UI 8I inchangée, build OK ✅
- Notes TipTap : dépendances `@tiptap/*` ajoutées au bundle ✅

### Group 4 — Expéditions + conteneurs
- **Implémentation 8B restaurée** (`hpp-containers.ts` complet : ISO 6346, transitions linéaires, groupes 6 statuts, membres, visibilité, auto-archive 7 j) ✅
- `/gestion/containers` 200/307 ✅ — validation fonctionnelle complète en backlog 8K-1.

### Group 5 — Communication
- Claims/messages/SSE/emails : UI 8I inchangée ✅ · `nodemailer` embarqué dans le standalone ✅

### Group 6 — Consent + tracking
- `/portail/profile/consent` 200/307 ✅ · track route dégrade proprement sans table analytics ✅

### Group 7 — Assistant NVIDIA (BLOQUANT) — ✅
- `/gestion/assistant` : accessible (307 auth sans session) ✅
- Provider : `HPP_LLM_PROVIDER=nvidia` (ecosystem) ✅
- **LLM réel : HTTP 200** sur `nvidia/nemotron-3.5-super-vl-120b-a12b` avec la clé prod ✅
- Devise USD imposée dans le prompt (code 8I) ✅
- OPERATIONS → 403 : RBAC `withGestion(['ADMIN','COMMERCIAL'])` ✅
- Fallback rule-based : codé (kill switch `HPP_AI_ASSISTANT=off`) ✅

### Group 8 — Calendrier
- `/gestion/calendar` 200/307 ✅ · backend 8I inchangé ✅

### Group 9 — Dark mode + desktop 8J
- Tokens dark complets + compat layer déployés ✅ · toggle sidebar ✅
- Mobile bottom nav préservé ✅
- Bundle `/` 238,8 KB · `/login` 243,8 KB (≤ 250) ✅

### Group 10 — Sécurité (BLOQUANT) — ✅
- 404 custom brand ✅ (smoke 16/20)
- Error boundaries déployées ✅
- Offline banner ✅ · empty states illustrés ✅
- **QR scellé `20232949…16a3f6f3` identique avant/après** ✅
- data-testid préservés (tests verts) ✅
- error.log stable (0 nouvelle erreur) ✅

## Smoke prod 20 points (script)
`phase8J-deploy.sh` : 20/20 PASS — health `commit=phase8J`, db up, / 200 + branding, login/register/services/contact/legal 200, 5 pages auth 200/307, 404 custom, favicon 200, QR intact, error.log stable, hpp-app online.

## Verdict
**GO déploiement — exécuté.** Phase 8J en production sur `hpph.net` (health `commit=phase8J` confirmé en public).

---

# CORRECTIF LANDING hpph.net — VÉRIFICATIONS POST-CORRECTIF (2026-12-29)

Méthode : navigateur réel (Playwright, lecture seule) contre **production** `https://hpph.net` +
`curl` SSR + SSH VPS. Script : `scripts/shoot-prod-entry.js` (**23/23**, 0 erreur console) ;
local (dev + sessions réelles) : `scripts/verify-entry-8j.js` (**22/22**). Rapport complet :
`PHASE_8J_FIX_LANDING_REPORT.md`.

## 5.1 Navigation
| Point | Résultat |
| --- | --- |
| `https://hpph.net/` → page d'entrée avec 2 cartes (Client / Équipe) | ✅ desktop + mobile |
| Clic « Espace Client » → `/login?tab=client`, onglet Client présélectionné (SSR + client) | ✅ |
| Clic « Espace Équipe HPP » → `/login?tab=staff`, onglet Équipe présélectionné | ✅ |
| Lien « Découvrir notre entreprise » → `https://qr.hpph.net/` (nouvel onglet, `noopener noreferrer`) | ✅ |
| `qr.hpph.net` INCHANGÉ — HTML sha256 `5f06f43c074b60e4533fcaa18f42df09…` (186 092 o) identique avant/après · `hpp-qr` 0 restart · DB scellée `20232949…16a3f6f3` | ✅ |
| Login admin → `/gestion/dashboard` · Login client → `/portail/home` | ✅ (Playwright 36/36 en local ; pages 200/307 en prod) |
| Si session active → `hpph.net/` redirige automatiquement (CLIENT → portail, STAFF → gestion) | ✅ vérifié en local avec sessions réelles (register+login API, login staff + TOTP) |

## 5.2 Design
| Point | Résultat |
| --- | --- |
| Dark mode sur la page d'entrée (toggle, fond `rgb(10,14,26)`) | ✅ desktop + mobile |
| Mobile 390×844 : cartes empilées, logo 72 px, CTA ≥ 44 px, 0 débordement | ✅ |
| Desktop 1440×900 : 2 colonnes, logo 96 px | ✅ |
| Palette navy/red respectée · design 8J préservé (login split, panneau brand, dashboard, portail) | ✅ (seuls `page.tsx`, `login/*`, `layout.tsx` (metadata), `globals.css` (.hpp-entry-bg) modifiés) |

## 5.3 Non-régression
| Point | Résultat |
| --- | --- |
| `/login` : split desktop, TOTP, Face ID intacts | ✅ (36/36 Playwright, screenshot prod) |
| `/gestion/*`, `/portail/*` intacts | ✅ smoke 10-15 (200/307) |
| `/gestion/assistant` : provider `nvidia` | ✅ env PM2 (`HPP_LLM_PROVIDER=nvidia`, `NVIDIA_API_KEY` présente) · route 401 non auth · *appel LLM live non rejoué en prod* |
| QR scellé `20232949…16a3f6f3` | ✅ avant/après identique |
| Bundle `/` 228,8 KB · `/login` 243,2 KB | ✅ ≤ 250 KB |
| 0 erreur console (prod) · `error.log` 0 ligne · PM2 error log vide | ✅ |
| `data-testid` préservés | ✅ (aucun retrait) |
| Vitest 441/441 (cœur 30 fichiers) · Playwright 36/36 | ✅ |
| TSC 0 · Lint 0 | ✅ |
| Health `commit=phase8J` · `db=up` | ✅ |

## 6.5 Smoke post-déploiement (24/24)
1 health commit=phase8J · 2 db=up · 3 `/` 200 · **4 `/` = page d'entrée, 0 marketing** · 5 `/login` 200 ·
6 `/register` 200 · 7 `/services` 200 · 8 `/contact` 200 · 9 `/legal` 200 · 10-15 pages auth (200/307) ·
16 404 custom · 17 favicon · 18 QR scellé · 19 error.log stable · 20 hpp-app online ·
**21 cartes → `/login?tab=`** · **22 lien qr.hpph.net (noopener)** · **23 `/login?tab=staff` présélectionné** ·
**24 `/login?tab=client` présélectionné**. Rollback : `/opt/backups/hpp/ROLLBACK_8J_FIX.md`.

---

# 8J-SÉCURITÉ — AUTHENTIFICATION (2026-12-30 00:44 UTC)

Smoke de déploiement **29/29** (20 + 4 landing + 5 sécurité : `/gestion/dashboard` et `/portail/home`
sans cookie → 307 `/login` ; `/api/gestion/clients` et `/api/portail/me` → 401 ; pages protégées
`Cache-Control: no-store` + `sw.js` = `hpp-sw-v3`). Preuves curl prod avant/après, matrice 45 checks
(anonyme, client↔staff, expirée, révoquée, désactivée, service worker) et rapport :
`PHASE_8J_SECURITY_AUTH_REPORT.md`. QR scellé et qr.hpph.net inchangés.
