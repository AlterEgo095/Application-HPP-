# PHASE 8K — BATCH 2 : IA STREAMING + MARKDOWN (P0-3) — RAPPORT CHIFFRÉ

> **Statut : BATCH 2 DÉPLOYÉ EN PROD le 2026-12-31 06:45 UTC — ⚠️ STOP : attente validation direction avant Batch 3 (241 couleurs #0B5FFF).**
> Prod actuelle : `phase8K-B2` — smoke 31/31, streaming NVIDIA réel prouvé par curl authentifié (16 events token), kill switch prouvé, QR scellé intact, Batch 1 intact (16/16 + 5/5).
> Plan de référence : `docs/PHASE_8K_PLAN.md` · Tag backup : `backup-pre-8K-B2-20261231-054512` · Tag livrable : `phase8K-B2-20261231-064226` (GitHub `main` = `25ea9c5b`).

## 1. Périmètre réalisé (strictement Batch 2)

| P0 | Correctif | Fichiers |
|---|---|---|
| **P0-3.a** | `react-markdown` 10.1.0 + `remark-gfm` 4.0.1 (**installé ce batch** — absent des deps contrairement au préavis) : gras, italique, listes, **tableaux GFM**, code blocks | `src/components/hpp/assistant/markdown-message.tsx` (nouveau) · `package.json` · `bun.lock` |
| **P0-3.b** | Streaming SSE : route accepte `Accept: text/event-stream` → NVIDIA `stream:true` → events `open` / `token` / `fallback` / `done` ; UI affiche les tokens au fil de l'eau (skeleton 1er token, jamais de bloc vide) | `src/app/api/gestion/assistant/chat/route.ts` · `src/lib/hpp-llm-provider.ts` (`streamWithNvidia`) · `src/lib/hpp-ai-assistant.ts` (`streamChatAssistant`) · `assistant-chat.tsx` |
| **P0-3.c** | Fallback TRANSPARENT : toute erreur (provider KO, HTTP≠200, timeout 15 s, flux interrompu **y compris mi-flux**, réponse vide) → event `fallback` avec la réponse rule-based complète + toast « mode basique » | idem |
| **P0-3.d** | Kill switch `HPP_AI_STREAM=off` → bloc JSON non-streaming (rollback à chaud, prouvé par curl §7.3) ; kill switch global `HPP_AI_ASSISTANT=off` inchangé (fallback, en bloc OU en event) | `route.ts` · `.env.example` |
| Outillage | Sonde captures + JWT de preuve + script deploy B2 | `scripts/probe-8k-b2.js` · `scripts/b2-sign-jwt.ts` · `scripts/phase8K-b2-deploy.sh` |

**Hors périmètre respecté** : 0 toucher B3 (241 couleurs), B4 (résiduels), Batch 1 (SW/offline), middleware, DB (0 migration), API métier. `git diff backup-pre-8K-B2` = 6 fichiers app + 5 scripts/tests.

## 2. Avant / après

| Mesure | AVANT (prod phase8K-B1) | APRÈS (prod phase8K-B2, sondé 06:45-07:00 UTC) |
|---|---|---|
| Réponse assistant | JSON bloc complet, texte brut `whitespace-pre-wrap` | **SSE tokens au fil de l'eau** + rendu markdown sécurisé |
| `Accept: text/event-stream` | ignoré (bloc JSON) | **flux SSE** (`event: open/token/fallback/done`) |
| Markdown (`**gras**`, liste, tableau GFM, code) | rendu littéralement | **rendu** (gras/italique/listes/tableaux/code) |
| Latence 1er contenu | bloc complet (p50 ≈ 3-7 s) | **premier token ≈ 1-2 s**, reste en continu |
| Fallback provider KO | bloc rule-based | **event fallback** (remplace le partiel) + toast « mode basique » |
| Copier réponse | absent | bouton Copier (clipboard + toast) |
| Kill switch streaming | inexistant | `HPP_AI_STREAM=off` → bloc JSON (§7.3) |
| Historique localStorage, suggestions, sonde RBAC 403 | — | **inchangés** (contrats testids e2e préservés) |

## 3. Sécurité markdown (obligatoire §5) — prouvée par test

- **HTML brut JAMAIS rendu** : react-markdown sans rehype-raw → `<script>alert(1)</script>` rendu **comme texte inerte** (testé unitairement + e2e : 0 balise `<script>` dans la bulle, texte visible).
- **URI dangereuses neutralisées** (urlTransform natif) : `[lien](javascript:alert(1))` → href vide ; `[lien](https://…)` → `target="_blank" rel="noopener noreferrer nofollow"` (asserté).
- **Images désactivées** : `![x](https://…)` → 0 `<img>`, texte alternatif affiché (asserté).
- 0 `dangerouslySetInnerHTML` dans l'app.

## 4. Invariants préservés (non-négociables) — preuves

| Invariant | Preuve |
|---|---|
| Rate limit 10/min/user | test unitaire dédié **en mode SSE** (11e → 429 JSON, 0 appel provider) + impl inchangée |
| Audit `AI_CHAT_REQUEST` METADATA ONLY | prod : `{"textLength":64,"historyLen":0,"fallbackUsed":false,"iaAvailable":true,"durationMs":7091,"mode":"stream","provider":"nvidia"}` — **jamais le contenu** ; test unitaire (message piégé absent du meta) |
| 0 PII au LLM | whitelist inchangée ; test streaming (payload provider sans `@`/`+243`/adresse avec client piégé en base) |
| OPERATIONS → 403 | 403 identique en SSE (test unitaire + e2e #4) — RBAC avant toute IA |
| Comportement bloc 8D-3/8I | 19/19 tests 8d3 passent (mode bloc inchangé, `stream:false` asserté) |
| SW v4 / /offline / RBAC B1 | sondes prod post-deploy : **sw-prod-check 5/5** + **verify-8k-b1 16/16** |

## 5. Gates

| Gate | Résultat |
|---|---|
| **Vitest core** | ✅ **452/452** (31 fichiers — 441 baseline + 11 nouveaux B2) |
| **Vitest IA/SSE ciblés** | ✅ 63/63 (B2 11/11 · 8d3 19/19 · provider · sse · rate-limit) |
| **TSC / Lint** | ✅ 0 erreur / 0 erreur |
| **Bundle** | ✅ **229,2 KB (`/`) · 243,6 KB (`/login`)** ≤ 250 — delta +0,2/+0,2 vs B1 (react-markdown est dans le chunk lazy `/gestion/assistant`, hors pages publiques) |
| **sw-prod-check (build local + prod)** | ✅ 5/5 dans les deux |
| **Playwright** | ✅ **spec 28 (nouveau) : 4/4** · spec 13 (8D-3) : 3/3 · spec 27 (8I) : **3/4** (test 3 = audit avec `provider` réel → **dépendant de `NVIDIA_API_KEY`**, absente du sandbox, présente en prod — le contrat est désormais satisfait côté code, preuve prod §7.2) |
| **Smoke 31 (prod)** | ✅ **31/31** — verdict « DÉPLOIEMENT phase8K-B2 OK » |
| **QR scellé** | ✅ `20232949…16a3f6f3` identique AVANT/APRÈS |
| **error.log prod** | ✅ 0 ligne (0 nouvelle erreur, y compris après l'appel NVIDIA réel de preuve) |

### §5b — Transparence (échecs pré-existants, hors périmètre)
- **`ai-assistant-8e.test.ts` : 15/15 échouent au HEAD pre-B2 déjà** (`__resetAiAssistantForTests` importé mais absent du code depuis le swap 8I — vérifié `git show HEAD`). Hors gate core 441. Candidat dette 8K (test du SDK z-ai obsolète).
- **Correctif pré-existant inclus dans B2** (périmètre assistant) : l'audit bloc n'incluait pas `provider`/`durationMs` malgré le contrat 8I testé — corrigé (metadata only inchangée, test 8d3 repasse).
- Environnement sandbox restauré vide (DB dev re-seedée, Chromium réinstallé, dirs racine root-owned de l'infra purgés/recréés — 0 donnée projet touchée, `upload/` intact).

## 6. Déploiement prod (2026-12-31 06:45 UTC)

- **Git AVANT deploy** (non-négociable) : `main` = `25ea9c5b` + tag `phase8K-B2-20261231-064226` poussés et vérifiés `ls-remote` (5 commits : backend SSE, frontend markdown, tests, deploy script, captures).
- **Artefact scellé** : `hpp-phase8K-B2-20261231-063558.tar.gz` — sha256 **`74750f530fbb73bda7ad08adceeb4c37ac08255c76d2ab046971605c9b4ea540`** — garde artefact **143 statics** (142 B1 + chunk markdown) — upload 107 457 302 octets, sha vérifié sur VPS par le pré-vol.
- **Backup T0** : DB `custom.db-pre-phase8KB2-20261231T064508Z` (integrity ok) + standalone **B1** `hpp-standalone-pre8KB2-20261231T064508Z`.
- Swap + `HPP_COMMIT=phase8K-B2` + pm2 restart --update-env (**3/3 secrets rechargés**, jamais affichés) + pm2 save.
- **SMOKE 31/31 PASS** · QR AVANT=APRÈS · rapport VPS `/opt/HPP-APP/logs/phase8KB2-20261231T064508Z`.

## 7. Preuves prod

### §7.1 Sondes navigateur (https://hpph.net)
- `sw-prod-check` → **5/5** (v4 actif, 0 page privée, 0 erreur)
- `verify-8k-b1` → **16/16** (registrations 4 routes · /offline · mode avion · cache privé · purge logout) — **Batch 1 intact après B2**

### §7.2 Streaming NVIDIA RÉEL (curl authentifié ADMIN local 127.0.0.1:3008, JWT signé SUR le VPS — secret jamais extrait ni affiché)
**16 events `token` au fil de l'eau** (chunks réels) puis :
```
event: done
data: {"fallbackUsed":false,"iaAvailable":true,"provider":"nvidia","model":"nvidia/nemotron-3.5-super-vl-120b-a12b","durationMs":7091,"suggestions":[…5],"mode":"stream"}
```
Texte reassemblé : « **Statistiques globales HPP (USD)** - 6 clients, 2 expéditions en transit… » — markdown gras+liste, chiffres du contexte (0 hallucination, 0 PII), 0 `<think>` exposé.

### §7.3 Kill switch `HPP_AI_STREAM=off` (curl, même requête avec Accept SSE)
- Serveur relancé avec `HPP_AI_STREAM=off` → réponse **`content-type=application/json` HTTP 200 bloc complet** (0 SSE) — rollback à chaud prouvé.
- Streaming actif → `content-type=text/event-stream` + events (§7.2).

### §7.4 Captures (prod build)
- `docs/8k-b2/b2-markdown.png` — markdown rendu (gras, liste, tableau)
- `docs/8k-b2/b2-toast-basique.png` — toast « Réponse générée hors IA (mode basique) » (fallback mocké)

## 8. Rollback prêt

| Objet | Mécanisme |
|---|---|
| Prod | `/opt/backups/hpp/ROLLBACK_8K_B2.md` (DB + standalone B1, 6 étapes, health attendu `phase8K-B1`) ; rollback auto sur smoke critique (déjà câblé dans le script) |
| **À chaud (sans redeploy)** | `HPP_AI_STREAM=off` dans `/opt/HPP-APP/.env` + `pm2 restart hpp-app --update-env` → réponses IA en bloc JSON (prouvé §7.3) |
| Code | `git revert af4f65e5 18d53a27` (0 migration) |
| SW clients | inchangé (v4 conservé — 0 impact PWA) |

## 9. Verdict Batch 2

**✅ P0-3.a/b/c/d atteints et PROUVÉS en prod réelle** (streaming NVIDIA 16 tokens, markdown sécurisé, fallback transparent, kill switch à chaud), invariants 8D-3/8I préservés et testés (rate limit, audit metadata-only, 0 PII, OPERATIONS 403), Batch 1 intact (16/16 + 5/5), QR scellé intact, rollback double (B1 + kill switch à chaud), git push confirmé avant deploy.

---
**⚠️ STOP — attente validation direction avant Batch 3 (codemod 241 × `#0B5FFF` → navy, 1 commit).** Aucune autre modification effectuée.
