-- ============================================================================
-- PHASE 8E — Éditeur riche + Templates texte + Historique versions + IA
-- Migration ADDITIVE versionnée (pattern 8A éprouvé — zéro ALTER, zéro DELETE)
-- Date : 2026-12-24
--
-- Contenu : 2 tables NOUVELLES (TextTemplate, TextVersion) + 3 index.
--   AUCUNE colonne existante modifiée · AUCUNE table touchée · AUCUN données migrées.
--   Les PDFs déjà émis restent immuables (pdfHash figé, Phase 3 — interdit 5).
--
-- Procédure prod (convention P0 prouvée) :
--   1. BACKUP T0 :  cp /opt/HPP-APP/db/custom.db /opt/HPP-APP/backups/db-pre-phase8E-$(date +%Y%m%dT%H%M%SZ).db
--                   + sqlite3 "$DB" ".backup '$DB.pre-phase8E-<ts>.snapshot'"
--   2. sqlite3 /opt/HPP-APP/db/custom.db << ce fichier (BEGIN/COMMIT inclus)
--   3. Vérifs : sqlite3 "$DB" "PRAGMA integrity_check;"        → ok
--               sqlite3 "$DB" "PRAGMA foreign_key_check;"       → 0 NOUVELLE violation
--               SELECT count(*) FROM TextTemplate;              → 0 attendu
--               SELECT count(*) FROM TextVersion;               → 0 attendu
--   4. Le deploy script (phase8E-deploy.sh) exécute ces étapes + smoke complet.
--
-- Idempotent : IF NOT EXISTS partout — re-exécution sans effet.
-- ============================================================================

PRAGMA foreign_keys = ON;
BEGIN TRANSACTION;

-- CreateTable TextTemplate (D-P8E-3 : 5 catégories FIXES contrôlées par zod au runtime)
CREATE TABLE IF NOT EXISTS "TextTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" DATETIME,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable TextVersion (D-P8E-4 : TTL 10 versions par clé, purge cron daily)
CREATE TABLE IF NOT EXISTS "TextVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TextTemplate_category_idx" ON "TextTemplate"("category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TextVersion_entityType_entityId_idx" ON "TextVersion"("entityType", "entityId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TextVersion_createdAt_idx" ON "TextVersion"("createdAt");

COMMIT;
