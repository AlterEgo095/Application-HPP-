-- ============================================================================
-- phase8G-migration.sql — Migration 8G (restaurée, D-P8G-*) — 100% additive.
-- Crée les tables 8C/8E/8F/8G absentes + filets de sécurité FTS.
-- INVARIANTS :
--   - Idempotente ×2 (CREATE ... IF NOT EXISTS + INSERT ... WHERE NOT EXISTS)
--   - Aucun DROP / DELETE / ALTER destructif (INC-8B-0 : db push INTERDIT)
--   - Garde FTS : le runner vérifie SELECT COUNT(*) FROM clients_fts avant/après
-- Exécution : UNIQUEMENT via scripts/apply-phase8-migrations.ts (runner idempotent)
--            ou `sqlite3 <db> < phase8G-migration.sql` ×2 sur le VPS.
-- ============================================================================

-- ---------- Phase 8C : messagerie en masse (D-P8C-1..6) ----------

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
CREATE UNIQUE INDEX IF NOT EXISTS "MassMessage_reference_key" ON "MassMessage"("reference");
CREATE INDEX IF NOT EXISTS "MassMessage_category_createdAt_idx" ON "MassMessage"("category", "createdAt");
CREATE INDEX IF NOT EXISTS "MassMessage_sentBy_sentAt_idx" ON "MassMessage"("sentBy", "sentAt");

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
CREATE INDEX IF NOT EXISTS "SavedRecipientList_createdBy_idx" ON "SavedRecipientList"("createdBy");

-- ---------- Phase 8E : templates texte + historique versions (D-P8E-3/4) ----------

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
CREATE INDEX IF NOT EXISTS "TextTemplate_category_idx" ON "TextTemplate"("category");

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
CREATE INDEX IF NOT EXISTS "TextVersion_entityType_entityId_idx" ON "TextVersion"("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "TextVersion_createdAt_idx" ON "TextVersion"("createdAt");

-- ---------- Phase 8F : champs personnalisés CRM (D-P8F-3..5) ----------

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
CREATE UNIQUE INDEX IF NOT EXISTS "CustomFieldDefinition_entityType_key_key" ON "CustomFieldDefinition"("entityType", "key");
CREATE INDEX IF NOT EXISTS "CustomFieldDefinition_entityType_isActive_idx" ON "CustomFieldDefinition"("entityType", "isActive");

CREATE TABLE IF NOT EXISTS "CustomFieldValue" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fieldId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CustomFieldValue_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "CustomFieldDefinition" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "CustomFieldValue_fieldId_entityId_key" ON "CustomFieldValue"("fieldId", "entityId");
CREATE INDEX IF NOT EXISTS "CustomFieldValue_entityType_entityId_idx" ON "CustomFieldValue"("entityType", "entityId");

-- ---------- Phase 8G : mailer + fil collaboratif notes (D-P8G-1..9) ----------

CREATE TABLE IF NOT EXISTS "EmailLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "cc" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "attachments" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "sentBy" TEXT NOT NULL,
    "sentAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EmailLog_status_createdAt_idx" ON "EmailLog"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "EmailLog_sentBy_idx" ON "EmailLog"("sentBy");
CREATE INDEX IF NOT EXISTS "EmailLog_to_idx" ON "EmailLog"("to");

CREATE TABLE IF NOT EXISTS "NoteComment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "noteId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "archivedAt" DATETIME,
    CONSTRAINT "NoteComment_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "ClientNote" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "NoteComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "NoteComment_noteId_idx" ON "NoteComment"("noteId");
CREATE INDEX IF NOT EXISTS "NoteComment_authorId_idx" ON "NoteComment"("authorId");

CREATE TABLE IF NOT EXISTS "NoteReaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "commentId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NoteReaction_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "NoteComment" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "NoteReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "NoteReaction_commentId_emoji_userId_key" ON "NoteReaction"("commentId", "emoji", "userId");
CREATE INDEX IF NOT EXISTS "NoteReaction_commentId_idx" ON "NoteReaction"("commentId");

-- Triggers note_8g : lastActivityAt du client touché à chaque commentaire (8G)
CREATE TRIGGER IF NOT EXISTS note_8g_touch_comment_ins
AFTER INSERT ON "NoteComment"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER))
    WHERE "id" = (SELECT "clientId" FROM "ClientNote" WHERE "id" = NEW."noteId");
END;

CREATE TRIGGER IF NOT EXISTS note_8g_touch_comment_upd
AFTER UPDATE ON "NoteComment"
BEGIN
    UPDATE "Client" SET "lastActivityAt" = (CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER))
    WHERE "id" = (SELECT "clientId" FROM "ClientNote" WHERE "id" = NEW."noteId");
END;

-- ---------- Filet FTS (no-op si clients_fts déjà présente — prod phase8B) ----------
-- Garde : CREATE IF NOT EXISTS + backfill idempotent (jamais de DELETE/DROP).

CREATE VIRTUAL TABLE IF NOT EXISTS "clients_fts" USING fts5(
    "client_id" UNINDEXED,
    "name",
    "email",
    "phone",
    "company"
);

CREATE TRIGGER IF NOT EXISTS clients_fts_insert
AFTER INSERT ON "Client"
BEGIN
    INSERT INTO clients_fts(client_id, name, email, phone, company)
    VALUES (NEW.id, NEW.name, COALESCE(NEW.email, ''), COALESCE(NEW.phone, ''), COALESCE(NEW.company, ''));
END;

CREATE TRIGGER IF NOT EXISTS clients_fts_update
AFTER UPDATE ON "Client"
BEGIN
    DELETE FROM clients_fts WHERE client_id = OLD.id;
    INSERT INTO clients_fts(client_id, name, email, phone, company)
    VALUES (NEW.id, NEW.name, COALESCE(NEW.email, ''), COALESCE(NEW.phone, ''), COALESCE(NEW.company, ''));
END;

CREATE TRIGGER IF NOT EXISTS clients_fts_delete
AFTER DELETE ON "Client"
BEGIN
    DELETE FROM clients_fts WHERE client_id = OLD.id;
END;

-- Backfill idempotent (les lignes déjà indexées ne sont jamais réécrites)
INSERT INTO clients_fts(client_id, name, email, phone, company)
SELECT c.id, c.name, COALESCE(c.email, ''), COALESCE(c.phone, ''), COALESCE(c.company, '')
FROM "Client" c
WHERE NOT EXISTS (SELECT 1 FROM clients_fts f WHERE f.client_id = c.id);
