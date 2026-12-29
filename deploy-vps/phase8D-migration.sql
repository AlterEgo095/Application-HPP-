-- ============================================================================
-- phase8D-migration.sql — Migration 8D-1 (consentement RGPD, D-P8D-1) — additive.
-- INVARIANTS : idempotente ×2 (CREATE ... IF NOT EXISTS) · aucun DROP/DELETE.
-- Exécution : runner scripts/apply-phase8-migrations.ts ou sqlite3 ×2 sur le VPS.
-- ============================================================================

CREATE TABLE IF NOT EXISTS "UserConsent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "consentType" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "grantedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" DATETIME,
    "version" TEXT NOT NULL DEFAULT '1.0',
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "purgedAt" DATETIME,
    CONSTRAINT "UserConsent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "UserConsent_userId_consentType_key" ON "UserConsent"("userId", "consentType");
CREATE INDEX IF NOT EXISTS "UserConsent_userId_idx" ON "UserConsent"("userId");
CREATE INDEX IF NOT EXISTS "UserConsent_granted_revokedAt_idx" ON "UserConsent"("granted", "revokedAt");
