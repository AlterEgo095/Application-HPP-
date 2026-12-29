-- ============================================================================
-- PHASE 8C — Messagerie en masse + Welcome Back (D-P8C-1..7)
-- Migration ADDITIVE versionnée (pattern 8A — zéro collision, zéro perte)
-- Date : 2026-12-23
--
-- Contenu :
--   1. ALTER TABLE Notification ADD COLUMN category (D-P8C-7, défaut SYSTEM)
--   2. CREATE TABLE MassMessage           (référence MSG-YYYY-NNNN, immutable)
--   3. CREATE TABLE SavedRecipientList    (D-P8C-6, soft-delete deletedAt)
--   4. 5 index additifs (Notification ×2, MassMessage ×3, SavedRecipientList ×1)
--
-- DDL extrait de la vérité terrain (sqlite_master du build 8C validé en dev),
-- alignement colonne-garanti avec prisma/schema.prisma @ phase8C.
--
-- Procédure prod (convention P0 prouvée) :
--   1. BACKUP T0 :  cp /opt/HPP-APP/db/custom.db /opt/HPP-APP/backups/db-pre-phase8C-$(date +%Y%m%dT%H%M%SZ).db
--   2. sqlite3 /opt/HPP-APP/db/custom.db << ce fichier (BEGIN/COMMIT inclus)
--   3. Vérifs : SELECT count(*) FROM MassMessage;        (0 attendu)
--               SELECT count(*) FROM SavedRecipientList; (0 attendu)
--               PRAGMA integrity_check;                  (ok attendu)
--               SELECT category, count(*) FROM Notification GROUP BY category; (SYSTEM = total)
--   4. Rollback si nécessaire : DROP TABLE MassMessage; DROP TABLE SavedRecipientList;
--      DROP INDEX Notification_category_createdAt_idx; DROP INDEX Notification_userId_category_readAt_idx;
--      ALTER TABLE Notification DROP COLUMN category;  (0 perte de données métier)
--
-- Garantie : 2 tables nouvelles + 1 colonne ajoutée avec défaut (aucune colonne
-- existante modifiée, aucun index existant touché). Les notifications existantes
-- reçoivent category='SYSTEM' — aucun comportement existant modifié.
-- ============================================================================

PRAGMA foreign_keys = ON;
BEGIN TRANSACTION;

-- 1. Notification.category (D-P8C-7) — ADD COLUMN avec défaut, additif pur
ALTER TABLE "Notification" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'SYSTEM';

-- 2. MassMessage (Phase 8C — envoi groupé immutable, numérotation MSG-YYYY-NNNN)
CREATE TABLE IF NOT EXISTS "MassMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reference" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "channels" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetData" TEXT NOT NULL,
    "sentAt" DATETIME,
    "sentBy" TEXT,
    "recipientCount" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MassMessage_sentBy_fkey" FOREIGN KEY ("sentBy") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- 3. SavedRecipientList (D-P8C-6 — listes de diffusion nommées, soft-delete)
CREATE TABLE IF NOT EXISTS "SavedRecipientList" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "clientIds" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "deletedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SavedRecipientList_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- 4. Index additifs
CREATE UNIQUE INDEX IF NOT EXISTS "MassMessage_reference_key" ON "MassMessage"("reference");
CREATE INDEX IF NOT EXISTS "MassMessage_category_createdAt_idx" ON "MassMessage"("category", "createdAt");
CREATE INDEX IF NOT EXISTS "MassMessage_sentBy_sentAt_idx" ON "MassMessage"("sentBy", "sentAt");
CREATE INDEX IF NOT EXISTS "Notification_category_createdAt_idx" ON "Notification"("category", "createdAt");
CREATE INDEX IF NOT EXISTS "Notification_userId_category_readAt_idx" ON "Notification"("userId", "category", "readAt");
CREATE INDEX IF NOT EXISTS "SavedRecipientList_createdBy_idx" ON "SavedRecipientList"("createdBy");

COMMIT;

-- Vérification immédiate (doit afficher 'ok') :
--   PRAGMA integrity_check;
