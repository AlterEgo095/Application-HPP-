# BACKLOG HPP — Finitions CMS + extensions Agent IA (post-audit 8I)

> Source : audit 8I (§7 volet A / volet B) + constats 8I. Priorisation par la
> direction. Aucune urgence bloquante — l'app est en production stable (8H).

## Volet A — CMS (finition, aucune urgence bloquante)

| # | Action | Effort | Risque si différé | Priorité |
|---|---|---|---|---|
| A-1 | Batch perf post-GO (D-P7-3) : RSC progressif, lazy `@tanstack/react-table`, purge deps mortes (`z-ai-web-dev-sdk` devenu inutilisé par le code 8I, next-auth, next-intl, mdxeditor, dnd-kit, react-syntax-highlighter…), re-mesure 28 pages vs budget | 2-3 j | budget +8 % persiste, TTI mobile dégradé | P1 |
| A-2 | Error/Loading/NotFound par segment (`error.tsx`/`loading.tsx`/`not-found.tsx`) + skip-link + route `/offline` précaquée par le SW | 1 j | UX cassée silencieusement hors-ligne | P1 |
| A-3 | Décision direction **dark mode** (ON = ThemeProvider + toggle / OFF = retirer tokens `.dark`) + layout desktop ≥ md pour /gestion (colonnes réelles au lieu du mobile forcé) | 1-2 j | expérience desktop médiocre | P2 |
| A-4 | Exposer les CustomFields (routes + UI) ou retirer les tables de la migration | 1 j | dette de schéma fantôme | P2 |
| A-5 | Sécurité mineure : rate limit + audit sur `/api/auth/refresh`, purge secrets de démo du repo, plan nonce CSP (P7) | 1 j | brute-force refresh, fuite repo | P2 |
| A-6 | ~~Re-synchroniser le repo sur l'artefact déployé~~ **FAIT en 8I** (src ≡ 8H, schema 41 modèles, migrations 8C→8H récupérées, tests assistant réécrits) | — | — | ✅ |
| A-7 | Données légales direction : saisir NIF/RCCM réels + CGV + signature (B-7) — action direction, pas code | 0 j dev | conformité fiscale contestable | P1 |

## Volet B — Agent IA (extensions après le swap 8I réussi)

| # | Action | Effort | Note | Priorité |
|---|---|---|---|---|
| B-1 | ~~Clés provider + env VPS~~ **FAIT en 8I** (NVIDIA NIM — direction 2026-12-28) | — | — | ✅ |
| B-2 | ~~Adapter + patch contexte + markdown UI~~ **FAIT en 8I** | — | — | ✅ |
| B-3 | ~~Tests 0-PII + fallback KO/timeout + e2e~~ **FAIT en 8I** (38 tests unit + spec 27 e2e) | — | — | ✅ |
| B-4 | ~~Audit meta durationMs/provider + runbook kill switch + smoke étendu~~ **FAIT en 8I** (phase8I-deploy.sh smoke 11) | — | — | ✅ |
| B-5 | **RAG FTS5** sur Documents/Notes (SQLite FTS5 déjà en place pour clients — étendre aux documents + notes, pas de vector DB au volume HPP) | 3-5 j | agent reste descriptif aujourd'hui | P3 |
| B-6 | **Assistant portail clients** (contexte self-scoped sur SES expéditions/factures, ton client, 0 agrégats internes) | 2-3 j | nouvelle surface RBAC — passer par rehearsal+smoke comme 8I | P3 |
| B-7 | Streaming SSE de la réponse LLM (supprimer l'attente blocante « L'assistant réfléchit… ») | 1-2 j | nécessite stream:true + SSE existant (messages) comme modèle | P4 |
| B-8 | Mémoire serveur de conversation (persistance des 20 tours au-delà du localStorage, multi-device) | 1-2 j | 0 PII : ne stocker que le contenu échangé (assumé direction) | P4 |

## Hygiène transverse

- **Retirer `z-ai-web-dev-sdk` des dependencies** une fois la prod 8I stabilisée
  (aucun import résiduel — vérifier par `rg "from 'z-ai-web-dev-sdk'" src` → 0).
- **Sandbox CI** : OOM killer sur 4 GB avec next dev (INC-8I-2) — documenter
  l'exigence : e2e contre standalone production (fait), ou sandbox ≥ 8 GB.
- **Monitorer** : `durationMs` dans AI_CHAT_REQUEST (audit viewer) — alerter si
  p95 > 15 s (le fallback prend le relais mais l'UX se dégrade).
- **Coût NVIDIA** : modèle gratuit — re-vérifier le quota mensuel NVIDIA NIM
  après 1 mois (volume estimé ~2 000 req/mois, rate 10/min/user inchangé).

## Reproductibilité

- Bundle de référence phase8I : `dist/hpp-phase8I-20261228T155831Z-standalone.tar.gz`
  (sha256 `55179b63a73939cb0af8a8d882f30f2c3eed88a44fa4ef062a5a54d63dc8b0e9`).
- Re-build identique : `bash deploy-vps/phase8I-build.sh` (dev server arrêté).
- Baseline : routes API 182 · TSC 0 · Vitest 614/614 · Playwright 65/65 ·
  coverage assistant 92,85 % / provider 100 %.
# BACKLOG — Phase 8K (dette technique)

Priorité : basse (prod phase8J fonctionne, validation smoke en place).

## 8K-1 — Suite de tests désynchronisée (70 échecs)
- 8B conteneurs : implémentation restaurée dans `hpp-containers.ts` (CRUD + groupes + membres + auto-archive) — ré-ancrer les tests `containers-8b.test.ts` sur l'implémentation actuelle.
- Tests mailer/calendar : dépendances d'environnement (SMTP, tables) — ajouter des doubles/mock et une DB de test complète.
- Tests 8E/8F : tables ou secrets absents en local — créer la DB de test 44 modèles (fait) et terminer les fixtures.
- Objectif : suite Vitest 100 % verte sur la baseline 441 + tests 8B-8I réancrés.

## 8K-2 — Lighthouse Perf ≥ 90 sur `/`
- Perf mesurée 73 en sandbox (LCP images services + socle React 19) : formats AVIF, priorisation LCP, réduction CSS (27 KB).

## 8K-3 — Audit dark mode page par page (58 pages)
- Compat layer en place ; vérifier les pages à surfaces hard-codées résiduelles.

## 8K-4 — Tables desktop denses
- Pipeline en 4 colonnes OK ; généraliser les tableaux (clients/devis/factures) au-delà de `max-w-4xl`.

## 8K-5 — Rotation des secrets
- VPS_PASS : à faire sous 24 h (fourni en clair dans le chat).
- NVIDIA_API_KEY : à faire sous 24 h (visible dans ecosystem lors de l'audit — rotation recommandée).
- GitHub token : révoquer après usage si token personnel.
