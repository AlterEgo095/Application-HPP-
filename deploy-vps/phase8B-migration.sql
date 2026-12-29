-- ============================================================================
-- PHASE 8B — Conteneurs / Dépôtage / Groupages
-- Migration ADDITIVE versionnée (pattern 8A/8E/8F éprouvé — zéro DROP, zéro ALTER)
-- Date : 2026-12-25
--
-- Contenu : 3 tables NOUVELLES (Container, ContainerGroup, GroupMember) + 6 index.
--   AUCUNE colonne existante modifiée · AUCUNE table touchée · 0 données migrées.
--   Shipment ne reçoit AUCUNE colonne (relation GroupMember uniquement).
--
-- ⚠ INVARIANT R-8B-0 : `prisma db push` est DÉSORMAIS INTERDIT sur ce projet —
--   il tente de dropper les tables virtuelles FTS5 (clients_fts*) invisibles au
--   modèle Prisma (INC-8B-0, réparé). Toute évolution de schéma passe par ce
--   fichier + scripts/apply-phase8B-migration.ts + `prisma generate` uniquement.
--
-- Procédure prod (convention P0/8E/8F prouvée) :
--   1. BACKUP T0 : sqlite3 /opt/HPP-APP/db/custom.db ".backup '/opt/HPP-APP/db/custom.db-pre-phase8B-$(date -u +%Y%m%dT%H%M%SZ)'"
--                 + PRAGMA integrity_check → ok
--   2. sqlite3 /opt/HPP-APP/db/custom.db < deploy-vps/phase8B-migration.sql
--   3. Vérifs : PRAGMA integrity_check → ok · foreign_key_check → 0 nouvelle
--      violation · .tables contient Container|ContainerGroup|GroupMember
--      · SELECT count(*) FROM Container → 0 · ContainerGroup → 0 · GroupMember → 0
--
-- Idempotent : IF NOT EXISTS partout — re-exécution ×2 sans effet ni erreur.
-- ============================================================================

PRAGMA foreign_keys = ON;
BEGIN TRANSACTION;
-- -->
CREATE TABLE IF NOT EXISTS "Container" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "number" TEXT NOT NULL,
    "seal" TEXT,
    "size" TEXT NOT NULL DEFAULT '40HC',
    "carrier" TEXT,
    "vessel" TEXT,
    "originPort" TEXT,
    "destPort" TEXT,
    "etdAt" DATETIME,
    "etaAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
-- -->
CREATE UNIQUE INDEX IF NOT EXISTS "Container_number_key" ON "Container"("number");
-- -->
CREATE INDEX IF NOT EXISTS "Container_status_idx" ON "Container"("status");
-- -->
CREATE TABLE IF NOT EXISTS "ContainerGroup" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reference" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "containerId" TEXT,
    "type" TEXT NOT NULL DEFAULT 'GROUPAGE',
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "closedAt" DATETIME,
    "archivedAt" DATETIME,
    "notes" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContainerGroup_containerId_fkey" FOREIGN KEY ("containerId") REFERENCES "Container" ("id") ON DELETE SET NULL ON UPDATE RESTRICT
);
-- -->
CREATE UNIQUE INDEX IF NOT EXISTS "ContainerGroup_reference_key" ON "ContainerGroup"("reference");
-- -->
CREATE INDEX IF NOT EXISTS "ContainerGroup_status_idx" ON "ContainerGroup"("status");
-- -->
CREATE INDEX IF NOT EXISTS "ContainerGroup_closedAt_archivedAt_idx" ON "ContainerGroup"("closedAt", "archivedAt");
-- -->
CREATE TABLE IF NOT EXISTS "GroupMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "clientVisible" BOOLEAN NOT NULL DEFAULT true,
    "addedBy" TEXT NOT NULL,
    "addedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" DATETIME,
    CONSTRAINT "GroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ContainerGroup" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "GroupMember_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
-- -->
CREATE UNIQUE INDEX IF NOT EXISTS "GroupMember_groupId_shipmentId_key" ON "GroupMember"("groupId", "shipmentId");
-- -->
CREATE INDEX IF NOT EXISTS "GroupMember_shipmentId_idx" ON "GroupMember"("shipmentId");
COMMIT;
-- ============================================================================
