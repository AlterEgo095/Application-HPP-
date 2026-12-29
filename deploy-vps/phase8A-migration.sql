-- ============================================================================
-- PHASE 8A — Templates de documents + Signature scellée + En-têtes
-- Migration ADDITIVE versionnée (audit §2.2 — zéro collision, zéro ALTER existant)
-- Date : 2026-12-22
--
-- Procédure prod (convention P0 prouvée) :
--   1. BACKUP T0 :  cp /opt/HPP-APP/db/custom.db /opt/HPP-APP/backups/db-pre-phase8A-$(date +%Y%m%dT%H%M%SZ).db
--   2. sqlite3 /opt/HPP-APP/db/custom.db << ce fichier (BEGIN/COMMIT inclus)
--   3. Vérifs : SELECT count(*) FROM DocumentTemplate;  (0 attendu)
--               prisma migrate diff  → vide après génération client
--   4. Redémarrer l'app (pm2 restart hpp-qr) + smoke : login, dashboard, émission
--      devis/facture de contrôle (fallback historique — aucun template actif).
--
-- Garantie : les 3 tables sont nouvelles (aucune table/colonne existante modifiée).
-- Les PDFs déjà émis restent immuables (pdfHash figé, Phase 3 — interdit 5).
-- ============================================================================

PRAGMA foreign_keys = ON;
BEGIN TRANSACTION;

-- CreateTable
CREATE TABLE IF NOT EXISTS "DocumentTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "layout" TEXT NOT NULL DEFAULT '{}',
    "headerHtml" TEXT,
    "footerHtml" TEXT,
    "signatureId" TEXT,
    "logoUrl" TEXT,
    "createdBy" TEXT NOT NULL,
    "updatedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DocumentSignature" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'DIRECTRICE',
    "imagePath" TEXT NOT NULL,
    "imageHash" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "widthPx" INTEGER NOT NULL DEFAULT 0,
    "heightPx" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DocumentHeader" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "headerHtml" TEXT NOT NULL,
    "footerHtml" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DocumentTemplate_docType_status_idx" ON "DocumentTemplate"("docType", "status");
CREATE INDEX IF NOT EXISTS "DocumentTemplate_status_idx" ON "DocumentTemplate"("status");
CREATE INDEX IF NOT EXISTS "DocumentSignature_isActive_idx" ON "DocumentSignature"("isActive");
CREATE INDEX IF NOT EXISTS "DocumentHeader_isDefault_idx" ON "DocumentHeader"("isDefault");

COMMIT;

-- ----------------------------------------------------------------------------
-- Vérifications post-migration (à exécuter séparément) :
--   SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'Document%';
--   → DocumentTemplate, DocumentSignature, DocumentHeader
--   SELECT COUNT(*) FROM DocumentTemplate;        → 0
--   SELECT COUNT(*) FROM DocumentSignature;       → 0
--   SELECT COUNT(*) FROM DocumentHeader;          → 0
--   PRAGMA integrity_check;                       → ok
-- ----------------------------------------------------------------------------
