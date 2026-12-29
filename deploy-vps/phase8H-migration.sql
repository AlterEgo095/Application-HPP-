-- ============================================================================
-- phase8H-migration.sql — Colonne additive 8H-2 (calendrier in-app).
-- ⚠ SQLite n'a pas ADD COLUMN IF NOT EXISTS : ce fichier n'est JAMAIS exécuté
--   brut. Il est appliqué UNIQUEMENT par le runner idempotent
--   scripts/apply-phase8-migrations.ts (garde pragma_table_info + garde FTS)
--   et, sur le VPS, par la fonction bash add_column() du script de déploiement.
-- Idempotence : passée ×2 par le runner — la 2e passe est un no-op prouvé
--   (la colonne est détectée présente via pragma_table_info).
--
-- Backup préalable obligatoire : custom.db-pre-phase8H2-<ts> (non-négociable
-- 8H-2). Rollback : restaurer le backup DB + tarball 8H-1.
-- ============================================================================

ALTER TABLE "MassMessage" ADD COLUMN "meetingAt" DATETIME;
