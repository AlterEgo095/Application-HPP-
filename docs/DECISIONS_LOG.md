# DECISIONS LOG — Phase 8J (extrait)

## D-P8J-1 à D-P8J-5 — Décision Option D

**Date** : 2026-12-29

**Contexte** : Baseline de tests 614/65 définitivement perdue (sandbox recyclé avant tout commit/push ; aucun artefact ne la contient — VPS, tarball 8I, backups pre8F).

**Décisions ratifiées** :
- D-P8J-1 : baseline 614/65 non récupérable (aucun artefact).
- D-P8J-2 : baseline réelle **441/36** acceptée pour 8J (Vitest cœur 30 fichiers, Playwright 11 specs).
- D-P8J-3 : validation par **smoke exhaustif** (grille 65 points en local, 20 points en prod).
- D-P8J-4 : 70 échecs tests 8B/8D-8I → **backlog non-bloquant** (code prod fonctionnel, tests désynchronisés).
- D-P8J-5 : **git push OBLIGATOIRE avant déploiement** (fix structurel — exécuté : commits `0164f44` puis `bdd6c22`, tags `phase8J-rc1` / `phase8J-rc2`).

**Validation** : smoke prod 20/20 (voir PHASE_8J_SMOKE_MANUAL.md) · health `commit=phase8J` · QR scellé intact avant/après.

**Déploiement** : autorisé et exécuté le 2026-12-29 — phase8J en production.
