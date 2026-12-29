-- ============================================================================
-- phase8D-columns.sql — Colonnes additives 8D (tracking users, D-P8D-2/3).
-- ⚠ SQLite n'a pas ADD COLUMN IF NOT EXISTS : ce fichier n'est JAMAIS exécuté
--   brut. Il est appliqué UNIQUEMENT par le runner idempotent
--   scripts/apply-phase8-migrations.ts (garde pragma_table_info + garde FTS)
--   et, sur le VPS, par la fonction bash add_column() du script de déploiement.
-- ============================================================================

ALTER TABLE "Client" ADD COLUMN "lastActivityAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "whatsappNumber" TEXT;
ALTER TABLE "User" ADD COLUMN "deviceModel" TEXT;
ALTER TABLE "User" ADD COLUMN "deviceOs" TEXT;
ALTER TABLE "User" ADD COLUMN "lastKnownLocation" TEXT;
ALTER TABLE "User" ADD COLUMN "lastKnownIp" TEXT;
