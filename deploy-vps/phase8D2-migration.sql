-- ============================================================================
-- phase8D2-migration.sql — Colonnes additives 8D-2 (analytics session, D-P8D-4).
-- ⚠ SQLite n'a pas ADD COLUMN IF NOT EXISTS : ce fichier n'est JAMAIS exécuté
--   brut. Il est appliqué UNIQUEMENT par le runner idempotent
--   scripts/apply-phase8-migrations.ts (garde pragma_table_info + garde FTS)
--   et, sur le VPS, par la fonction bash add_column() du script de déploiement.
-- ============================================================================

ALTER TABLE "User" ADD COLUMN "analyticsSessionCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "analyticsLastActionAt" DATETIME;
