-- ============================================================================
-- phase8C-columns.sql — Colonnes additives 8C sur tables pré-existantes.
-- ⚠ SQLite n'a pas ADD COLUMN IF NOT EXISTS : ce fichier n'est JAMAIS exécuté
--   brut. Il est appliqué UNIQUEMENT par le runner idempotent
--   scripts/apply-phase8-migrations.ts (garde pragma_table_info + garde FTS)
--   et, sur le VPS, par la fonction bash add_column() du script de déploiement.
-- ============================================================================

-- Phase 8C (D-P8C-1) : catégorie de notification (SYSTEM | ANNOUNCEMENT | MEETING | INFO | ALERT)
ALTER TABLE "Notification" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'SYSTEM';
