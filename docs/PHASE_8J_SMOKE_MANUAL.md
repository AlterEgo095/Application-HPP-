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
