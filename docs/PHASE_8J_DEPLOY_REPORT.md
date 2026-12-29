# PHASE 8J — RAPPORT DE DÉPLOIEMENT

Date : 2026-12-29 · Statut : **NO-GO** — déploiement non exécuté.

## 0. Accès SSH — confirmé

| Contrôle | Résultat |
| --- | --- |
| Hôte | `vmi3058261` · uptime 16 j 19 h |
| Santé prod | `{"status":"ok","db":"up","commit":"phase8I"}` sur `127.0.0.1:3008` |
| QR scellé | `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` — identique au scellé |
| PM2 `hpp-qr` | online · **0 restart** · uptime 5 j |
| Disque | 26 G libres (87 % utilisé) |

Le VPS n'a subi **aucune modification** : toutes les opérations ont été en lecture (SSH/SFTP).

## 1. Récupération source 8I — réussie

Source téléchargée depuis `/opt/HPP-APP/.next/standalone/` et packée en tarball (SHA `99881426…`) :

| Élément | Avant | Après récupération |
| --- | --- | --- |
| Routes API | 166 | **182** |
| Libs `hpp-*.ts` | 0 feature 8I | **62** (12/12 features présentes) |
| Modèles Prisma | 31 | **44** (schema pre8I) |
| Tests VPS | — | 0 (non déployés sur le VPS) |
| Migrations SQL | 6 | 14 (8A→8H) |

Les 4 libs manquantes du standalone (`hpp-llm-provider`, `hpp-custom-fields`, `hpp-mass-message`, `hpp-text-templates`) ont été restaurées depuis la copie locale `/tmp/my-project`.

## 2. Fusion 8J — appliquée

38 fichiers design 8J réappliqués sur la base 8I : tokens navy/red, `globals.css`, logo + assets, boutons/inputs/cards/tables, sidebar, landing, login split, dashboard, portail home, error boundaries, 404.

- `npx tsc --noEmit` : **0 erreur** après corrections (`MutationType`, `SequenceType`, `sanitizeRichText`, bucket rate-limit).
- `npm run build` : **OK**.
- Bundle gzip : `/` **238,8 KB** · `/login` **243,8 KB** (≤ 250 KB).
- Aucun fichier backend 8I écrasé par 8J : les libs et routes API sont celles du VPS.

## 3. Tests — baseline 614/65 NON rétablie

| Suite | Résultat | Verdict |
| --- | --- | --- |
| Vitest cœur (30 fichiers) | **441/441** | vert |
| Vitest complet (71 fichiers) | **915/985** — 70 échecs | rouge |
| Playwright | non relancé sur la fusion | bloqué par le critère 614/65 |

Échecs restants : implémentation 8B conteneurs absente de tous les snapshots (`createContainer`, `listContainers`, `CONTAINER_NUMBER_REGEX` introuvables), tests mailer/calendar dépendants de l'environnement, et tests 8E/8F nécessitant des tables ou des secrets absents. Le FTS5 a été réparé (migration 8G appliquée), ce qui a fait passer `search-8g` à 14/14.

La baseline 614/65 n'existe dans aucun artefact disponible : ni le VPS (0 test), ni le tarball 8I (build seul), ni les backups pre8F (32 fichiers / 441 tests).

## 4. Gates de déploiement

| Critère | Statut |
| --- | --- |
| SSH VPS | OK |
| Source 8I récupérée | OK — 182 routes |
| Features 8I 12/12 | OK |
| 8J design appliqué | OK |
| TSC 0 | OK |
| Build | OK |
| Bundle ≤ 250 KB | OK |
| Vitest 614/614 | **KO** — 441 cœur, 915/985 complet |
| Playwright 65/65 | **KO** — non rétabli |
| QR scellé | OK (prod intacte) |
| Rollback | OK — tag `backup-pre-restore-20261229T103953Z` + tarball local |
| VPS_PASS | reçu via env var, non stocké |

## 5. Verdict

**NO-GO — déploiement 8J interdit.** La prod phase8I reste intacte et functional (health OK, QR scellé, 0 restart). Le code 8I+8J est assemblé, typé et buildé, mais la baseline de tests 614/65 n'est pas rétablie : déployer maintenant violerait le non-négociable.

## 6. Prochaines étapes

1. Récupérer l'implémentation 8B conteneurs et la suite 614/65 depuis une archive source complète (pas le standalone).
2. Rejouer `Vitest 614/614` et `Playwright 65/65` sur la fusion.
3. Si la direction accepte la baseline réelle 441/36, tracer une décision explicite (DECISIONS_LOG) avant tout déploiement.
4. Puis seulement : tarball scellé 8J, smoke 20 points, déploiement, QR avant/après.

Backup local : `backups/local-pre-restore-20261229T103953Z.tar.gz` (10,2 MB) · tag git `backup-pre-restore-20261229T103953Z`.
