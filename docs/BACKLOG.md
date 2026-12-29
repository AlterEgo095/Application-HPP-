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
