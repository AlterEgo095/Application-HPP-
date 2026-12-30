# PHASE 8K — PLAN DE CORRECTION (Temps 2)

> **Statut : PLAN — ⚠️ STOP : attente GO direction avant Temps 3 (implémentation).** Baseline prod : `phase8J-fix2` (smoke 31/31, 441 Vitest, 36 Playwright, QR scellé intact).
> Référence : `docs/PHASE_8K_AUDIT_MOBILE_UX.md` (score global 3,4/5 → cible 4,5). Preuves : `docs/8k-audit/`.

## 0. Arbitrages direction (validés) + non-négociables

| Arbitrage | Décision |
|---|---|
| Splash screen | **A — splash animé logo HPP** (+ `background_color` navy : fin du flash blanc) |
| Streaming IA | **A — SSE tokens au fil de l'eau** (flag env, fallback blocant conservé) |
| Sentry | **B — attendre credentials** → reporté backlog 8L |
| Devices réels | **A — la direction produira les 8 vidéos** ; l'agent fournit checklist + sondes (`scripts/audit-8k-mobile-probe.js`) |

**Non-négociables** : 0 changement comportemental (visuel + streaming uniquement — 0 Prisma, 0 API métier, 0 middleware) · 441 Vitest + 36 Playwright verts · QR scellé `20232949…16a3f6f3` intact · commits intermédiaires (INC-8H-1) · git push après chaque batch · rollback prêt par batch.

## 1. Ordre d'implémentation — 5 batchs

P0-1 + P0-2 traités **ensemble** : le precache du shell SW échoue à cause de la 404 `/offline` — les deux ne sont corrigeables que l'un avec l'autre.

| Batch | Contenu | Ancres code |
|---|---|---|
| **B1 — PWA réelle (P0-1 + P0-2)** | Composant d'enregistrement SW global (root layout, enregistre le **v3 tel quel**) ; création `/offline` (page navy statique) ; precache shell `Promise.allSettled` (remplace `addAll.catch` silencieux, `sw.js:30`) → bump **v4** ; manifest `background_color` navy | `(install)/app/page.tsx` → nouveau composant ; `public/sw.js` ; `app/offline/page.tsx` (nouveau) |
| **B2 — IA premium (P0-3 + streaming, arbitrage A)** | `react-markdown` (déjà dep, 0 import) + styles GFM navy/red (tableaux scrollables) ; **Copier/Réessayer** (P0-10) ; SSE streaming tokens derrière flag `HPP_AI_STREAM` (défaut off) | `assistant-chat.tsx` ; `api/gestion/assistant/chat/route.ts` ; `lib/hpp-ai-assistant.ts`, `hpp-llm-provider.ts` ; infra SSE de réf. `api/gestion/messages/[threadId]/stream` |
| **B3 — Marque 8J mobile (P0-4)** | Migration mécanique `#0B5FFF` (**241 occ. / 60+ fichiers**) → tokens navy (`bg-navy-*`, texte `#0846B8` ≥ AA, dark `#2E65A9`) ; codemod **1 commit** + revue visuelle light/dark ; PDF `hpp-pdf.tsx` revus en premier | grep `#0B5FFF` → 0 ; `globals.css` tokens |
| **B4 — P0 résiduels + quick wins P1** | P0-5 cartes admin More conditionnées ADMIN (affichage only, garde serveur inchangée) ; **P0-6 splash animé logo HPP** (arbitrage A) + `apple-touch-startup-image` ; P0-8 ErrorState+retry `/portail/home` ; P0-9 haptique `navigator.vibrate(10)` (SwipeableRow, BottomNav) ; P1-3 relier les 4 modules orphelins à More ; P1-9 purge deps mortes (`framer-motion`, `z-ai-web-dev-sdk` ; `react-markdown` devenu utilisé) ; **P0-7 clavier/sheets conditionné** au test device direction (fix 1 ligne si confirmé, sinon clos) | `more/page.tsx` ; manifest + assets splash ; `portail/home/page.tsx` ; `bottom-sheet-vaul.tsx` |
| **B5 — Backlog 8L** | Voir §6 — hors phase 8K, démarrera sur GO séparé | — |

**Cadenas de déploiement, par batch** : commits `fix(8K): batch N — …` → gate §4 vert → `git push` (flushera aussi les commits d'audit 8K locaux, `main` ahead 7) → build + deploy VPS (procédure 8J fix2 §9) → smoke 31 + sondes 8K → **GO batch suivant**.

## 2. Estimation effort par batch

| Batch | Effort | Cumul |
|---|---|---|
| B1 — SW global + `/offline` + precache | **2-3 h** | 2-3 h |
| B2 — markdown + SSE streaming | **4-6 h** | 6-9 h |
| B3 — codemod `#0B5FFF` 241 occ. | **3-4 h** | 9-13 h |
| B4 — P0 résiduels + quick wins | **4-5 h** | 13-18 h |
| **Total 8K** | **≈ 13-18 h (≈ 2 j-dev)** | B5 reporté |

Gain attendu : B1 → axe 1 (3,0 → ~4,0) ; B2 → axe 4 (2,5 → ~4,5) ; B3 → axe 5 (3,0 → ~4,5) ; B4 → axes 3/7/8. **Global estimé après B1-B4 : ≈ 4,4-4,5.** Budget dur par batch : tout débordement → backlog 8L, pas d'improvisation.

## 3. Rollback par batch

| Batch | Déclencheur | Rollback | Impact |
|---|---|---|---|
| B1 | smoke SW KO, page privée en cache, offline régressé | Revert commits B1 (retrait composant d'enregistrement, `sw.js` → v3, suppression `/offline`) ; si besoin redeploy tarball `phase8J-fix2` | Retour état actuel (SW enregistré sur `/app` seul) ; 0 perte de données |
| B2 | XSS suspect, fallback/403/429 régressés, latence dégradée | **À chaud : `HPP_AI_STREAM=off`** (0 deploy) ; revert commits markdown/Copier-Réessayer | Retour au mode blocant actuel |
| B3 | Contraste AA cassé, régression light/dark, PDF déformés | Revert du **commit codemod unique** + redeploy | Retour visuel `phase8J-fix2` |
| B4 | RBAC visuel erroné, splash dégradé, crash UI | Reverts **individuels** (1 commit par fix) | Retrait à la carte |

Procédure commune : backup T0 + tarball `phase8K-batchN-base` avant chaque batch ; rollback prod = redeploy tarball précédent + restart PM2 ; `git revert` conserve l'historique (INC-8H-1).

## 4. Tests obligatoires après chaque batch

**Gate commun (bloquant avant push, puis re-vérifié après deploy)** :
1. `npm run test` → **441/441 Vitest** ; 2. `npm run test:e2e` → **36/36 Playwright** ; 3. `npx tsc --noEmit` = 0 + `npm run lint` = 0 ; 4. bundle ≤ **250 KB** gzip sur `/`, `/login`, `/gestion/dashboard`, `/portail/home` (`scripts/measure-bundle.py`) ; 5. RBAC inchangé : `/gestion/*` 307, `/api/gestion/*` 401, IA OPERATIONS 403 ; 6. `scripts/sw-prod-check.js` → 0 page privée en cache + purge logout ; 7. **smoke 31 points** (`docs/PHASE_8J_SMOKE_MANUAL.md`) après chaque deploy ; 8. QR scellé : sha256 `qr.hpph.net` inchangé (réf. `20232949…16a3f6f3`, sonde live `5f06f43c…0470f86c`).

**Spécifiques par batch** :
- **B1** : registrations SW ≥ 1 sur `/`, `/login`, `/gestion`, `/portail` · `/offline` 200 puis servie du cache en mode avion (test Playwright) · shell précaché 5/5.
- **B2** : e2e assistant (403/429/timeout) inchangés · premier token < 1,5 s (flag on) · fallback transparent (`fallbackUsed`) · test injection `<script>` neutralisé · 0 PII.
- **B3** : `rg "#0B5FFF" src` → **0** · captures 390×844 light/dark conformes navy/red · contrastes ≥ AA.
- **B4** : More filtré par rôle (ADMIN voit 6 cartes, COMMERCIAL/OPERATIONS 0) · splash sans flash blanc · 0 module orphelin.

Mesures avant/après à chaque batch : `scripts/audit-8k-mobile-probe.js` (TTFB/FCP/LCP/CLS/poids JS) + captures — re-mesure Lighthouse 28 pages → 8L si le binaire reste indisponible au sandbox.

## 5. P0 vs P1 vs P2

| Niveau | Contenu | Traitement |
|---|---|---|
| **P0** (bloquant UX) | P0-1, P0-2 → B1 · P0-3 (+streaming) → B2 · P0-4 → B3 · P0-5, P0-6, P0-8, P0-9, P0-10, P0-7 (conditionné) → B4 | **Tout en 8K** |
| **P1** (marginal impactant) | Promus : P1-1 streaming → B2 (arbitrage A) · Quick wins : P1-3, P1-9 → B4 | **Partiel en 8K** |
| **P1 reportés** | P1-2 PTR portail, P1-4 palette portail, P1-5 transitions, P1-7 BroadcastChannel, P1-8 virtualisation, P1-10 polish | **Backlog 8L** |
| **P2** (dette/confort) | 8K-10/11/12, 8K-1/2/3, Sentry, mémoire multi-tours IA (B-8) | **Backlog 8L** |

## 6. Reporté — backlog 8L (hors phase 8K)

| Item | Motif report |
|---|---|
| Sentry prod (DSN) | Arbitrage direction **B** — attendre credentials |
| P1-2 Pull-to-refresh portail (9 listes) | Hors quick wins ; candidat de rattrapage si B4 finit en avance |
| P1-4 Palette de recherche portail (self-scoped, ≈ 1 j) | Volume |
| P1-5 Transitions de page / View Transitions | Après stabilisation SW + splash |
| P1-7 BroadcastChannel logout + purge IndexedDB (8K-11) | Touche la couche auth — jamais en parallèle de B1-B3 |
| P1-8 Virtualisation listes > 100 items | Après re-mesure Lighthouse |
| P1-10 AVIF + dates relatives + scroll shadow | Polish fin |
| Dette 8K-10 (JWT revoke au logout), 8K-12 (`proxy.ts`), 8K-1 (40 tests rouges), 8K-2 (Lighthouse ≥ 90), 8K-3 (dark audit 58 pages) | Batch dette dédié (≈ 3 j) |
| Mémoire multi-tours IA (B-8) | P4 de l'audit |

## 7. Risques principaux + mitigations

| Risque | Mitigation |
|---|---|
| SW v4 = changement de comportement réseau pour tous les visiteurs | B1 enregistre le v3 **tel quel** (0 règle nouvelle) ; v4 = precache `allSettled` uniquement ; sonde SW avant/après ; rollback 1 revert |
| Codemod 241 occ. casse un contraste ou un PDF | 1 commit mécanique + revue visuelle page par page light/dark + grep 0 + contrastes AA ; PDF `hpp-pdf.tsx` revus en premier |
| Markdown : contenu LLM rendu comme HTML | `react-markdown` échappe par défaut (0 `dangerouslySetInnerHTML`) ; test injection `<script>` bloquant |
| Streaming dégrade le fallback (timeout/429/kill switch) | Flag `HPP_AI_STREAM` défaut **off** ; chemin blocant conservé intact ; rollback à chaud |
| Dépassement bundle 250 KB (markdown + splash) | Mesure à chaque batch ; si dépassement → dynamic import `react-markdown`/splash |
| Dérive de périmètre (B4 déborde) | Budget dur par batch ; débordement → 8L |
| QR scellé / surfaces privées touchées | QR vérifié à chaque deploy ; 0 commit `qr.hpph.net` ; 0 middleware/Prisma/API métier ; tarball scellé par batch |

---
**⚠️ STOP — `PHASE_8K_PLAN.md` livré. Attente GO direction avant Temps 3 (implémentation par batchs). Aucun commit, aucun déploiement avant GO.**
