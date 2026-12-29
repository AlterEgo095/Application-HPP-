# GOVERNANCE — HPP Inov Group (invariants permanents)

> **Ce document fait autorité.** Tout commit, déploiement ou manipulation DB contrevient à
> ces invariants = incident. Mis à jour à chaque phase si de nouveaux invariants émergent.
> Créé en 8H-3 (consolidation des invariants accumulés Phases 2 → 8H).

## 1. Invariants DB

| Invariant | Origine | Règle |
|-----------|---------|-------|
| **`prisma db push` INTERDIT** | INC-8B-0 | Aucun `db push` (ni `--accept-data-loss`). Le seul chemin d'évolution du schéma = migrations SQL versionnées + runner idempotent. |
| **Migrations SQL versionnées uniquement** | INC-8B-0 | Fichiers `deploy-vps/phase*-migration.sql` / `phase*-columns.sql`. Les fichiers de colonnes (`*-columns.sql`) ne sont JAMAIS exécutés bruts (SQLite n'a pas `ADD COLUMN IF NOT EXISTS`) — appliqués par le runner `scripts/apply-phase8-migrations.ts` (local) ou la fonction bash `add_column()` (VPS). |
| **Garde FTS obligatoire** | 8G/8H | Toute migration vérifie `SELECT COUNT(*) FROM clients_fts` avant/après — toute variation (ou `DROP clients_fts`) = ABORT immédiat. |
| **Garde `pragma_table_info`** | 8C→8H | Chaque `ALTER TABLE ADD COLUMN` n'est appliqué que si la colonne absente (idempotence). Les migrations de tables passent ×2 (preuve d'idempotence). |
| **`integrity_check` obligatoire** | 8H-0 | `PRAGMA integrity_check` = `ok` après toute manipulation DB. |
| **Backup DB avant toute migration** | 8B | `custom.db-pre-<phase>-<ts>` (`.backup` / `VACUUM INTO` WAL-consistent) + sha256, AVANT la première écriture. |
| **ORDRE des migrations phase 8** | 8H-3 | 1. `phase8C-columns.sql` · 2. `phase8G-migration.sql` ×2 · 3. `phase8D-migration.sql` ×2 · 4. `phase8D-columns.sql` · 5. `phase8D2-migration.sql` · 6. `phase8H-migration.sql`. |

## 2. Invariants Git / FS

| Invariant | Origine | Règle |
|-----------|---------|-------|
| **Commits intermédiaires** | INC-8H-1 | Un commit après chaque sous-phase livrée (jamais > 1 sous-phase non commitée — mitigation perte FS). |
| **Tarball de sécurité par phase** | 8H | `backups/hpp-<phase>-safety-<ts>.tar.gz` avant toute opération risquée. |
| **`VPS_PASS` / secrets jamais loggés ni commités** | sécurité | Aucune valeur secrète dans les logs, les docs, les commits, ni `echo` dans les scripts. Les scripts reçoivent les creds par env et n'impriment que leur présence/absence. |
| **SECRET-SCAN avant tout tarball de déploiement** | 8D/8H | Artefact sans `.env*`, sans `*.db`/`*.db-wal`/`*.db-shm` — vérifié automatiquement par le script d'assemblage. |

## 3. Invariants déploiement

| Invariant | Origine | Règle |
|-----------|---------|-------|
| **Sceau QR vérifié avant/après** | audit Phase 1 | sha256 de `/opt/HPP-QR/data/hpp.db` = `2023294953ac0b0963c493e652d3f7fe361134c51fc7fe17bf60163216a3f6f3` avant TOUTE intervention, après TOUTE intervention, + `pm2 hpp-qr` 0 restart. Toute variation = incident immédiat. |
| **Staging rehearsal obligatoire** | 8D/8H | Boot standalone local (port dédié 3009, DB copiée) + smoke avant tout déploiement. Pas de déploiement sans rehearsal. |
| **Smoke gates = ABORT + rollback** | 8D/8H | Toute gate échouée pendant le déploiement → rollback automatique (DB backup + standalone précédent + pm2 sur commit précédent) puis exit non-zero. |
| **Prod non touchée sans `VPS_PASS`** | direction | Le déploiement reste une opération direction ; l'agent prépare le bundle et se tient prêt. |
| **Swap sibling (jamais in-place)** | 8D | Le nouveau standalone est extrait dans un dossier sibling puis `mv` — rollback instantané par `mv` inverse. |
| **e2e en sous-lots serveur frais** | INC-8H-2/5 | Les suites Playwright s'exécutent via l'orchestrateur `tests-e2e/run-lots-8h3.sh` : 7 sous-lots avec serveur DEV frais entre chaque (lot max ≈ 3 specs sur machine 4 GB). Le build production exige le dev server arrêté (OOM 137 constaté 8H-3). |

## 4. Invariants données / vie privée

| Invariant | Origine | Règle |
|-----------|---------|-------|
| **0 PII dans les caches clients** | 8D/8H | IndexedDB / localStorage : jamais d'email/téléphone client (ids + titres uniquement). |
| **0 PII au LLM** | 8D-3 | Contexte assistant = whitelist numérique (compteurs) ; audit `AI_CHAT_REQUEST` sans valeur PII ; asserté en tests. |
| **Consentement LU côté serveur** | 8D-1 | `hasConsent` vérifié serveur avant toute collecte — jamais au client. Révocation → purge immédiate + filet cron. |
| **PDF factures immuables** | Phase 3 | Sceau sha256 d'une facture de référence (`deploy-vps/pdf-seal-phase3.sha256`) vérifié à chaque déploiement (byte-identique). |

## 5. Invariants qualité

| Invariant | Origine | Règle |
|-----------|---------|-------|
| **Baseline de non-régression** | 8H | Suites Vitest + Playwright : toute phase doit livrer avec baseline + nouveaux tests, 0 échec. |
| **0 nouvelle dépendance npm sans décision** | 8D | Toute ajout de dépendance = décision loggée (DECISIONS_LOG) ; sinon interdit. |
| **Tests calendrier/incidents régressifs** | INC-8H-3 | Chaque bug latent corrigé = test de régression dédié committé. |
| **Bundle tracking** | 8F/8G | Somme chunks client gzip mesurée par build ; delta par phase ≤ budget annoncé (8H : +15 KB). |

## 6. Références

- `docs/INCIDENTS.md` — historique complet des incidents et mitigations.
- `docs/DECISIONS_LOG.md` — décisions D-P* numérotées.
- `docs/BACKUP_PROCEDURE.md` — sauvegardes horaires VPS.
- `deploy-vps/phase8G8D8H-deploy.sh` — implémentation exécutable des invariants §3.
