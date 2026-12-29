/**
 * Runner de migration phase8D2 — colonnes User analytics (compteurs simples).
 * Applique deploy-vps/phase8D2-migration.sql avec garde pragma_table_info
 * (SQLite n'a pas ADD COLUMN IF NOT EXISTS) — idempotent ×2 garanti.
 *
 * Pattern 8D/8G éprouvé. INVARIANT : `prisma db push` INTERDIT (INC-8B-0) —
 * migrations 100% ADDITIVES, aucun DROP/DELETE — clients_fts et triggers
 * 8F/8G intouchés (garde FTS).
 *
 * Usage :
 *   DATABASE_URL=file:/home/z/my-project/db/custom.db npx tsx scripts/apply-phase8D2-migration.ts
 *   DATABASE_URL=file:/home/z/my-project/db/test-custom.db npx tsx scripts/apply-phase8D2-migration.ts
 */

const COLUMNS_8D2: [string, string][] = [
  ['analyticsSessionCount', 'INTEGER NOT NULL DEFAULT 0'],
  ['analyticsLastActionAt', 'DATETIME'],
]

async function main() {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    const existing = (await db.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM pragma_table_info('User')`,
    )) as { name: string }[]
    const have = new Set(existing.map((r) => r.name))
    let added = 0
    for (const [col, typ] of COLUMNS_8D2) {
      if (have.has(col)) {
        console.log(`[8D2-migration] colonne déjà présente : User.${col} (skip — idempotent)`)
        continue
      }
      await db.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN "${col}" ${typ}`)
      added++
      console.log(`[8D2-migration] colonne ajoutée : User.${col} ${typ}`)
    }

    // --- Vérifications (garde FTS + état) ---
    const ftsCount = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM clients_fts`,
    )) as { c: bigint }[]
    const clientCount = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM "Client"`,
    )) as { c: bigint }[]
    const consentCols = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM pragma_table_info('User') WHERE name IN ('analyticsSessionCount','analyticsLastActionAt')`,
    )) as { c: bigint }[]
    console.log(`[8D2-migration] colonnes User 8D2 ajoutées : ${added}/2 (présentes : ${Number(consentCols[0]?.c ?? 0)}/2)`)
    console.log(`[8D2-migration] garde FTS : clients_fts=${Number(ftsCount[0]?.c ?? 0)} / Client=${Number(clientCount[0]?.c ?? 0)}`)
  } finally {
    await db.$disconnect()
  }
}

void main().catch((e) => {
  console.error('[8D2-migration] ÉCHEC', e)
  process.exit(1)
})
