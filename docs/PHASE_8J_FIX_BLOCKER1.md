# BLOCAGE 1 — Enquête régression tests

Date : 2026-12-29 · Règle : zéro déploiement tant que la baseline 8I n'est pas rétablie.

## Réponse : Cas C — features et tests absents du workspace officiel

### Preuves

**A. Historique git**
- `git log --oneline -30` : 27 commits, aucun commit 8I (`8462c132` absent), aucun commit 8J (`6520b2b2`, `f2447a9a` absents).
- `git cat-file -t 8462c132` → `Not a valid object name`.
- `git reflog` : HEAD = `eac4886f` (snapshot pré-8I). Les commits 8J créés dans la session précédente ont été perdus lors du recyclage du sandbox.
- `git branch -a` : une seule branche `main`, aucun tag.

**B. Workspace officiel `/home/z/my-project` (avant restauration)**
- Tests unitaires : **32 fichiers** (attendu 38) · 441 tests.
- Tests e2e : **11 specs** (attendu 20) · 36 tests.
- Routes API : **166** (attendu 182).
- Features 8D-8I : **0/12** fichiers `src/lib/hpp-*.ts` présents.
- Dossiers `assistant`, `calendar`, `consent`, `containers`, `emails` : absents.

**C. Snapshots 8I disponibles**
- `dist/hpp8I-root-20261228T155455Z` : **182 routes API** (bon nombre), mais **0 test**, 0 `tests-unit`, 0 `tests-e2e`, pas de `prisma/`.
- `dist/hpp8I-root-20261228T155831Z` : idem, 182 routes, 0 test.
- `dist/hpp-phase8I-20261228T155831Z-standalone.tar.gz` : 91 MB, build standalone uniquement, **0 test** (vérifié par `tar -tzf`).
- SHA256 du tarball : `55179b63a73939cb0af8a8d882f30f2c3eed88a44fa4ef062a5a54d63dc8b0e9`.
- `backups/src-pre-phase8-20261222T071246Z.tar.gz` : archive pré-phase 8, antérieure à 8I.

**D. Copie `/tmp/my-project` (workspace de la session précédente)**
- 210 routes API · 70 pages · **12/12 features 8D-8I présentes** · 71 fichiers de tests unitaires · 30 specs e2e.
- Mais : suite Vitest = **1 120 tests, 222 échecs (16 fichiers)** ; schema Prisma 31 modèles alors que la DB de test en contient 50 (modèles 8D-8I manquants dans le client).
- Ce workspace est un état expérimental post-8I, pas la baseline scellée 614/65.

**E. Tarball 8I**
- Présent, mais **sans tests** : impossible de restaurer la baseline 614/65 depuis cet artefact.

### Analyse du delta

| Métrique | Attendu 8I | Workspace officiel | Delta | Explication |
| --- | --- | --- | --- | --- |
| Vitest | 614 | 441 | -173 | 6 fichiers de tests 8D-8I absent du snapshot ; features non restaurées |
| Playwright | 65 | 36 | -29 | 9 specs 8D-8I absentes |
| Routes API | 182 | 166 | -16 | routes assistant/calendar/emails/consent/containers absentes |
| Features 8D-8I | 12 | 0 | -12 | jamais commitées dans ce repo |

Le repo officiel a été **recyclé sur un snapshot antérieur à 8I**. Les commits 8I n'ont jamais été poussés dans ce dépôt (seuls des artefacts de build/déploiement existent), et les commits 8J de la session précédente ont été perdus au recyclage. La copie `/tmp` contient les features mais pas une baseline de tests cohérente.

### Plan d'action

1. **STOP déploiement** — ne pas déployer 8J sur une base 166 routes / 0 feature 8I.
2. Récupérer la **source 8I scellée** (pas le standalone) : archive source + `tests-unit` + `tests-e2e` + `prisma/schema.prisma` + DB de test. Le tarball `55179b63…` est un build, il ne contient pas les tests.
3. Restaurer le workspace depuis cette source, appliquer les migrations 8D→8H, régénérer le client Prisma (50 modèles, defaults `cuid()`/`now()`), puis rejouer les 614 tests.
4. Réappliquer 8J sur cette base correcte (les fichiers 8J sont récupérables depuis `/tmp/my-project` : `design-tokens.ts`, `logo.tsx`, `globals.css`, pages, etc.).
5. Avant tout déploiement : `Vitest 614/614`, `Playwright 65/65`, 182 routes, 12/12 features, 0 fichier supprimé.

### Verdict

- Baseline 8I restaurée : **NON**
- BLOCAGE 1 : **STOP ABSOLU** — Cas C
- Déploiement 8J : **INTERDIT** tant que la baseline 614/65 n'est pas rétablie sur une base 182 routes / 12 features.
