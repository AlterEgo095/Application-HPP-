# PHASE 8I — HYBRIDE + LLM SWAP (NVIDIA NIM) — Notes de phase

**Date** : 2026-12-28 · **Type** : Implémentation GO (post-audit 8I) · **Statut** : prête — déploiement en attente VPS_PASS

---

## 1. Périmètre livré

| # | Étape | Statut | Preuve |
|---|---|---|---|
| 1 | A-6 re-sync repo ↔ artefact 8H | ✅ | src ≡ tarball scellé (0 diff) · schema 41 modèles · routes 182 · TSC 0 · Vitest 589/589 · Playwright 61/61 · commit `8462c132` |
| 2 | Adapter `hpp-llm-provider.ts` + swap `hpp-ai-assistant.ts` | ✅ | provider NVIDIA NIM (OpenAI-compatible), fallback 8D-3 intact, route invariants inchangés (RBAC · 10/min · audit metadata-only · kill switch) |
| 3 | 5 bugs audit corrigés | ✅ | currency:'USD' · role:'system' ×2 · model+température 0.3 · markdown UI · audit meta +durationMs/provider |
| 4 | Tests 8I | ✅ | Vitest **614/614** (25 nouveaux ≥15) · Playwright **65/65** (4 nouveaux ≥3, spec 27) · coverage hpp-ai-assistant **92,85 %** · hpp-llm-provider **100 %** |
| 5 | Bundle phase8I + scripts deploy | ✅ prêt | `dist/hpp-phase8I-20261228T155831Z-standalone.tar.gz` (86 MB, sha256 `55179b63a73939cb0af8a8d882f30f2c3eed88a44fa4ef062a5a54d63dc8b0e9`) · `phase8I-build.sh` · `phase8I-deploy.sh` — exécution VPS attend VPS_PASS |
| 6 | docs/BACKLOG.md (CMS finitions) | ✅ | volets A-1→A-7 + B-5/B-6 8I |

## 2. Décision provider (direction 2026-12-28)

- **NVIDIA NIM** remplace le plan Groq D-P8-1 : clé fournie par la direction, modèle
  `nvidia/nemotron-3.5-super-vl-120b-a12b` (**gratuit**) — API OpenAI-compatible
  `https://integrate.api.nvidia.com/v1/chat/completions`.
- Smoke réel (clé validée) : HTTP 200 · p50 ≈ 3 s · p95 ≈ 7 s (modèle de
  raisonnement : `reasoning_content` séparé, `max_tokens` ≥ 1000 requis).
- Env : `HPP_LLM_PROVIDER=nvidia` · `NVIDIA_API_KEY` (jamais en repo, jamais
  loggée) · `HPP_NVIDIA_MODEL` (défaut ci-dessus).
- **Filet intact** : sans provider configuré → fallback rule-based 8D-3 (0 régression).
- Kill switch : `HPP_AI_ASSISTANT=off` inchangé.

## 3. Preuves d'exécution NVIDIA réelle

- e2e spec 27 : 4/4 passés — **4 appels AI_CHAT_REQUEST audités avec
  `provider: nvidia`, `durationMs` 6,8-10,0 s, `iaAvailable: true`**
  (UI → route → adapter → NVIDIA → rendu markdown, end-to-end).
- 0 PII vérifiée par test dédié (payload sérialisé sans email/téléphone/adresse).

## 4. Incidents résolus pendant 8I

| INC | Symptôme | Cause | Correctif |
|---|---|---|---|
| INC-8I-1 | Copie de restore dans le mauvais sens (src → snapshot) : 15 fichiers du snapshot écrasés | boucle de copie inversée | **0 perte src/** (les versions locales = git HEAD) ; snapshot restauré 1:1 depuis le tarball scellé 8H (diff = 0) |
| INC-8I-2 | Serveur dev tué par l'OOM killer (RSS 2,4 GB sur 4 GB) pendant les e2e | next dev Turbopack | webServer Playwright → **standalone de production** (artefact identique à la prod) ; build en 3 GB max |
| INC-8I-3 | Standalone : trace nft Turbopack partielle (lru-cache `index.min.js`, sharp…) + stub `@prisma/client-<hash>` écrasé par le complétage | trace arbre bun + boucle complétage sans exclusions | complétage générique **avec exclusion @prisma/.prisma** + gate stub dans le tarball ; bundle re-scellé et validé en runtime |
| INC-8I-4 | DB dev `custom.db` malformée + `HPP_AUTH_SECRET` perdu du `.env` de travail | corruption pré-existante / édition .env | DB recréée (schema 41 modèles) + seed démo + secret restauré depuis git HEAD ; PDFs orphelins `invoices/2026` archivés (`PDF_ALREADY_FROZEN` était le garde légal correct) |

## 5. Runbook de déploiement (à exécuter quand VPS_PASS est fourni)

```bash
# 1. Build + scellement (fait — re-exécutable à l'identique)
bash deploy-vps/phase8I-build.sh          # → dist/hpp-phase8I-<ts>-standalone.tar.gz + .sha256

# 2. Upload du bundle (VPS_PASS en env, jamais commité)
VPS_PASS='…' python3 deploy-vps/sftp_put.py dist/hpp-phase8I-20261228T155831Z-standalone.tar.gz dist/hpp-phase8I-20261228T155831Z.sha256

# 3. Déploiement + smoke 20 points (NVIDIA réel en staging puis en prod)
VPS_PASS='…' NVIDIA_API_KEY='…' CRON_SECRET='…' \
ADMIN_EMAIL=… ADMIN_PASS=… ADMIN_TOTP=… \
STAFF_EMAIL=… STAFF_PASS=… OPS_EMAIL=… OPS_PASS=… \
CLIENT_EMAIL=… CLIENT_PASS=… \
python3 deploy-vps/ssh_run.py "deploy8I" <<'EOS'
sudo bash /home/aenews/hpp-phase8I-20261228T155831Z-standalone.tar.gz-deploy || true  # voir phase8I-deploy.sh
EOS
# (la séquence exacte : scp du script puis sudo bash phase8I-deploy.sh <tarball> — cf. §3 ci-dessous)

# 4. En cas de souci : rollback un-ligne imprimé par le script (DB + standalone 8H + env).
```

Séquence détaillée côté VPS (exécutée par `phase8I-deploy.sh`) :
1. Pré-vol (binaires · sha256 · disque ≥ 5 GB · health commit=phase8H · QR scellé)
2. Backup T0 (DB `.backup` + tar standalone 8H + comptages)
3. Extraction + gates artefact (provider 8I · 0 z-ai · 0 secret) + **gates schema**
   (tables 8B-8H présentes — **0 migration SQL**)
4. **Staging rehearsal port 3009** : (a) sans provider → boot + chat contrat stable ;
   (b) avec clé → **appel NVIDIA réel HTTP 200**
5. Injection idempotente `HPP_LLM_PROVIDER`/`NVIDIA_API_KEY`/`HPP_NVIDIA_MODEL`
   dans `.env` VPS + ecosystem pm2 (clé jamais loggée, chmod 600)
6. Swap sibling standalone + `HPP_COMMIT=phase8I` + `pm2 restart hpp-app --update-env` + `pm2 save`
7. Smoke 20 points (dont 11 = **provider nvidia en prod** + OPERATIONS 403 ·
   16 cron INC-12 · 18 PDF scellé · 19 QR scellé · 20 error.log)
8. Bilan : 20/20 → **GO PRODUCTION FINALE** ; tout échec → ABORT + rollback automatique

## 6. Ce qui a changé (fichiers)

- `src/lib/hpp-llm-provider.ts` (**nouveau**) — Adapter LLM (NVIDIA NIM)
- `src/lib/hpp-ai-assistant.ts` — swap provider · currency USD · role system · meta durée
- `src/app/api/gestion/assistant/chat/route.ts` — audit meta + durationMs/provider
- `src/components/hpp/assistant/assistant-chat.tsx` — react-markdown + remark-gfm
- `prisma/schema.prisma` — schema 8H 41 modèles (restore A-6)
- `tests-unit/hpp-llm-provider.test.ts` (**nouveau**, 19 tests) · `tests-unit/ai-assistant-8d3.test.ts` (migré adapter, 19 tests) · `tests-unit/cleanup.ts` (tables 8B-8H)
- `tests-e2e/27-assistant-8i.spec.ts` (**nouveau**, 4 tests)
- `deploy-vps/phase8I-build.sh` + `deploy-vps/phase8I-deploy.sh` (**nouveaux**)
- `package.json` — + nodemailer@^6.10.1 · + remark-gfm@^4.0.1 · + @types/nodemailer
- `tsconfig.json` — exclude dist/ + script bun · `playwright.config.ts` — webServer prod (INC-8I-2)
