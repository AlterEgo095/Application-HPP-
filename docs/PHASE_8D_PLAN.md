# PHASE 8D PLAN — Consentement + Tracking + AI Assistant (1 page)
**Date** : 2026-12-25 · **Prérequis** : 8G-4 déployé en prod (`phase8G`) · **Statut** : attente validation direction — AUCUN code avant GO

## Décisions D-P8D-1..7 (recommandations = A, à ratifier)

| # | Décision | Choix recommandé |
|---|---|---|
| D-P8D-1 | Consentement | **A** — granulaire 4 cases (DEVICE_INFO, GEOLOCATION, WHATSAPP, ANALYTICS), pas de pré-cochage |
| D-P8D-2 | Device info | **A** — collecte au login (parse userAgent + lastKnownIp), si consenti |
| D-P8D-3 | Géoloc | **A** — 1re fois au login (si consenti), fallback silencieux si refus navigateur |
| D-P8D-4 | WhatsApp | **A** — champ manuel profil, persisté si consenti |
| D-P8D-5 | AI chat | **A** — étendre SDK 8E (`chatAssistant`), fallback rule-based |
| D-P8D-6 | UI assistant | **A** — page `/gestion/assistant` (RBAC ADMIN+COMMERCIAL), lazy-loaded |
| D-P8D-7 | Page consentement | **A** — `/portail/profile/consent` dédiée + wizard inscription |

## Étapes (dans l'ordre, gates entre chaque)

1. **Migration** : `deploy-vps/phase8D-migration.sql` (table `UserConsent` + unique `[userId,consentType]` + 2 index ; 5 colonnes additives `"User"`) — 100% additive, idempotente ×2, **garde FTS**, `db push` INTERDIT → `prisma generate` seul
2. **8D-1 Consentement** : lib `hpp-consent.ts` · API `GET/POST /api/portail/profile/consent` · UI `/portail/profile/consent` (4 toggles + tout accepter/refuser + version) · wizard inscription · révocation → purge async + filet cron `consentsPurged`
3. **8D-2 Tracking** : lib `hpp-device.ts` (parseur UA in-house, 0 dépendance) · hook login (device + IP si consenti) · géoloc navigateur 1re connexion · champ WhatsApp profil · section « Données collectées » (transparence) — **dernière position seulement, jamais continu**
4. **8D-3 AI chat** : lib `hpp-ai-context.ts` (whitelist numérique) + `chatAssistant` sur SDK 8E · API `POST /api/gestion/ai/chat` (bucket `ai-assistant` 10/min/user existant, audit `AI_CHAT_REQUEST` sans contenu) · UI `/gestion/assistant` lazy (4 suggestions rapides) · fallback rule-based + kill switch `HPP_AI_ASSISTANT=off`
5. **Tests** : ~+47 unit · ~+9 e2e → baseline **625/67** MUST rester verts · TSC 0 · Lint 0 · bundle ≤ 250 KB gzip (AssistantChat lazy, 0 nouvelle dépendance)
6. **Build + sceau** : `phase8D-build.sh` → tarball + sha256 scellé
7. **Déploiement** : `phase8D-deploy.sh` (pattern 8G : backup T0 → migration ×2 → garde FTS → swap sibling → `HPP_COMMIT=phase8D` + pm2 save → smoke 12 points → sceau QR avant/après) — après GO direction + VPS_PASS

## Invariants non négociables

- ❌ Aucune collecte sans consentement explicite (lu côté serveur, jamais confié au client)
- ❌ Aucune PII au LLM (contexte synthétique : counts, aggregates, moyennes — test asserting)
- ❌ Révocation = suppression données concernées (async + filet cron daily)
- ❌ Pas de tracking continu (dernière position seulement)
- ❌ `db push` INTERDIT (INC-8B-0) — migration SQL versionnée idempotente
- ❌ QR scellé intact · cron daily fonctionnel (réponse enrichie additive)
- ❌ Bundle ≤ 250 KB gzip · rate limit 10/min/user sur AI chat · RBAC matrice §7 stricte

## Estimation & test plan

Volume ~+47 unit / +9 e2e · fichiers clés : `hpp-consent.ts`, `hpp-device.ts`, `hpp-ai-context.ts`, `hpp-ai-assistant.ts` (+chat), 3 routes API, 2 pages + wizard + section profil · Aucune modification destructive existante (ajouts only).

**Validation direction attendue** : « D-P8D-1..7 = A (recommandations validées) » + confirmation 8G-4 prod → GO code 8D-1..3 → build → déploiement → **GO 8H (dernière phase : offline étendu + calendrier D-P8G-5=B reporté)**.
