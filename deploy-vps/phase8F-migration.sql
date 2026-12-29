-- ============================================================================
-- PHASE 8F — Custom fields CRM extensible + FTS5 + cursor pagination
-- Migration ADDITIVE versionnée (pattern 8A/8E éprouvé — zéro DELETE de données)
-- Date : 2026-12-25
--
-- Contenu :
--   1. Tables NOUVELLES CustomFieldDefinition + CustomFieldValue (+ 3 index).
--   2. Table virtuelle FTS5 clients_fts (regular content — copies indexées
--      name/email/phone/company ; client_id UNINDEXED).
--   3. Triggers de synchronisation :
--      - clients_fts_insert/update/delete (update = DELETE + INSERT, pattern
--        recommandé FTS5 — UPDATE direct interdit sur certaines colonnes) ;
--      - client_8f_lastactivity_ins/upd : maintient Client.lastActivityAt
--        (INTEGER ms epoch — COMPATIBLE Prisma DateTime, JAMAIS CURRENT_TIMESTAMP
--        qui écrirait du TEXT illisible par Prisma) ;
--      - client_8f_touch_* : activité sur ClientNote/FollowUp/Quote/Shipment
--        rafraîchit Client.lastActivityAt (aucune modification de route).
--   4. Colonne ADDITIVE Client.lastActivityAt (nullable) — @guarded : ajoutée
--      seulement si absente (pré-check pragma_table_info côté script/test).
--   5. Backfill : lastActivityAt = updatedAt pour lignes NULL ; FTS peuplé depuis
--      Client existant (DELETE + INSERT = état toujours cohérent au re-run).
--
-- Procédure prod (convention P0/8E prouvée) :
--   1. BACKUP T0 : sqlite3 /opt/HPP-APP/db/custom.db ".backup '/opt/HPP-APP/db/custom.db-pre-phase8F-$(date -u +%Y%m%dT%H%M%SZ)'"
--                 + PRAGMA integrity_check → ok
--   2. ALTER gardé : sqlite3 "$DB" "SELECT 1 FROM pragma_table_info('Client') WHERE name='lastActivityAt'" | grep -q 1 \
--        || sqlite3 "$DB" "ALTER TABLE \"Client\" ADD COLUMN \"lastActivityAt\" DATETIME;"
--   3. sqlite3 /opt/HPP-APP/db/custom.db < deploy-vps/phase8F-migration.sql
--   4. Vérifs : PRAGMA integrity_check → ok · foreign_key_check → 0 nouvelle
--      violation · .tables contient CustomFieldDefinition|CustomFieldValue|clients_fts
--      · SELECT count(*) FROM clients_fts == SELECT count(*) FROM Client
--
-- Idempotent : IF NOT EXISTS partout + backfill DELETE/INSERT + ALTER gardé
--              → re-exécution ×2 sans effet ni erreur.
-- Interdits respectés : valeurs NULL par défaut · QR scellé intouché · cron
-- daily intouché (INC-12) · soft-delete only (isActive=false, valeurs gardées).
-- ============================================================================

PRAGMA foreign_keys = ON;
BEGIN TRANSACTION;
-- -->
CREATE TABLE IF NOT EXISTS "CustomFieldDefinition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entityType" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "fieldType" TEXT NOT NULL,
    "enumValues" TEXT,
    "validation" TEXT,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "defaultValue" TEXT,
    "visibleInList" BOOLEAN NOT NULL DEFAULT false,
    "filterable" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" DATETIME,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
-- -->
CREATE UNIQUE INDEX IF NOT EXISTS "CustomFieldDefinition_entityType_key_key" ON "CustomFieldDefinition"("entityType", "key");
-- -->
CREATE INDEX IF NOT EXISTS "CustomFieldDefinition_entityType_isActive_idx" ON "CustomFieldDefinition"("entityType", "isActive");
-- -->
CREATE TABLE IF NOT EXISTS "CustomFieldValue" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fieldId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CustomFieldValue_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "CustomFieldDefinition" ("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
-- -->
CREATE UNIQUE INDEX IF NOT EXISTS "CustomFieldValue_fieldId_entityId_key" ON "CustomFieldValue"("fieldId", "entityId");
-- -->
CREATE INDEX IF NOT EXISTS "CustomFieldValue_entityType_entityId_idx" ON "CustomFieldValue"("entityType", "entityId");
-- -->
-- Table virtuelle FTS5 (D-P8F-1) — régulière (contenu dupliqué dans shadow
-- tables) : supporte DELETE par colonne + triggers d'écriture depuis Client.
CREATE VIRTUAL TABLE IF NOT EXISTS "clients_fts" USING fts5(
    "client_id" UNINDEXED,
    "name",
    "email",
    "phone",
    "company"
);
-- -->
-- Sync FTS depuis Client — INSERT (AFTER INSERT)
CREATE TRIGGER IF NOT EXISTS clients_fts_insert AFTER INSERT ON "Client"
BEGIN
    INSERT INTO clients_fts(client_id, name, email, phone, company)
    VALUES (NEW.id, NEW.name, COALESCE(NEW.email, ''), COALESCE(NEW.phone, ''), COALESCE(NEW.company, ''));
END;
-- -->
-- Sync FTS depuis Client — UPDATE (DELETE + INSERT : pattern FTS5 recommandé)
CREATE TRIGGER IF NOT EXISTS clients_fts_update AFTER UPDATE ON "Client"
BEGIN
    DELETE FROM clients_fts WHERE client_id = OLD.id;
    INSERT INTO clients_fts(client_id, name, email, phone, company)
    VALUES (NEW.id, NEW.name, COALESCE(NEW.email, ''), COALESCE(NEW.phone, ''), COALESCE(NEW.company, ''));
END;
-- -->
-- Sync FTS depuis Client — DELETE
CREATE TRIGGER IF NOT EXISTS clients_fts_delete AFTER DELETE ON "Client"
BEGIN
    DELETE FROM clients_fts WHERE client_id = OLD.id;
END;
-- -->
-- lastActivityAt (D-P8F-2) — init à l'INSERT si NULL (= createdAt, INTEGER ms
-- déjà stocké par Prisma → cohérence de type).
CREATE TRIGGER IF NOT EXISTS client_8f_lastactivity_ins AFTER INSERT ON "Client"
WHEN NEW."lastActivityAt" IS NULL
BEGIN
    UPDATE "Client" SET "lastActivityAt" = NEW."createdAt" WHERE "id" = NEW."id";
END;
-- -->
-- lastActivityAt — refresh à tout UPDATE qui ne la positionne pas explicitement.
-- Écriture en INTEGER ms epoch (compat Prisma) — JAMAIS CURRENT_TIMESTAMP (TEXT).
-- La récursion du même trigger est bloquée par défaut (PRAGMA recursive_triggers
-- OFF) ; le WHEN s'auto-neutralise de toute façon (la valeur change à chaque passe).
CREATE TRIGGER IF NOT EXISTS client_8f_lastactivity_upd AFTER UPDATE ON "Client"
WHEN NEW."lastActivityAt" IS OLD."lastActivityAt"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE "id" = NEW."id";
END;
-- -->
-- Touch triggers : activité métier (notes / tâches / devis / colis) rafraîchit
-- Client.lastActivityAt — aucune route modifiée (choix trigger du plan 8F).
CREATE TRIGGER IF NOT EXISTS client_8f_touch_crmnote_ins AFTER INSERT ON "ClientNote"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE "id" = NEW."clientId";
END;
-- -->
CREATE TRIGGER IF NOT EXISTS client_8f_touch_crmnote_upd AFTER UPDATE ON "ClientNote"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE "id" = NEW."clientId";
END;
-- -->
CREATE TRIGGER IF NOT EXISTS client_8f_touch_followup_ins AFTER INSERT ON "FollowUp"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE "id" = NEW."clientId";
END;
-- -->
CREATE TRIGGER IF NOT EXISTS client_8f_touch_followup_upd AFTER UPDATE ON "FollowUp"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE "id" = NEW."clientId";
END;
-- -->
CREATE TRIGGER IF NOT EXISTS client_8f_touch_quote_ins AFTER INSERT ON "Quote"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE "id" = NEW."clientId";
END;
-- -->
CREATE TRIGGER IF NOT EXISTS client_8f_touch_quote_upd AFTER UPDATE ON "Quote"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE "id" = NEW."clientId";
END;
-- -->
CREATE TRIGGER IF NOT EXISTS client_8f_touch_shipment_ins AFTER INSERT ON "Shipment"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE "id" = NEW."clientId";
END;
-- -->
CREATE TRIGGER IF NOT EXISTS client_8f_touch_shipment_upd AFTER UPDATE ON "Shipment"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) WHERE "id" = NEW."clientId";
END;
COMMIT;
-- ============================================================================
-- GUARDED ALTER (hors transaction, exécuté conditionnellement par le script de
-- déploiement / le parser de test — jamais par ce fichier directement) :
--   ALTER TABLE "Client" ADD COLUMN "lastActivityAt" DATETIME;
-- ============================================================================
-- -->
-- Backfill (idempotent) : toute ligne NULL reçoit updatedAt (INTEGER ms).
BEGIN TRANSACTION;
-- -->
UPDATE "Client" SET "lastActivityAt" = "updatedAt" WHERE "lastActivityAt" IS NULL;
-- -->
-- Peuplement FTS depuis Client existant — DELETE + INSERT = état cohérent au re-run.
DELETE FROM clients_fts;
-- -->
INSERT INTO clients_fts(client_id, name, email, phone, company)
SELECT id, name, COALESCE(email, ''), COALESCE(phone, ''), COALESCE(company, '') FROM "Client";
COMMIT;
-- ============================================================================
