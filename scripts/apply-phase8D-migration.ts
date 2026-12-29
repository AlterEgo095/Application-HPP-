/**
 * Runner de migration phase8D — applique deploy-vps/phase8D-migration.sql
 * (100% idempotent, IF NOT EXISTS) + phase8D-columns.sql (ALTER TABLE User
 * ADD COLUMN ×5, appliquées UNIQUEMENT si absentes — garde pragma_table_info,
 * SQLite n'a pas ADD COLUMN IF NOT EXISTS) via Prisma ($executeRawUnsafe,
 * un statement par marqueur). Pattern 8G éprouvé. INVARIANT : `prisma db push`
 * INTERDIT (INC-8B-0) — migrations 100% ADDITIVES, aucun DROP/DELETE —
 * clients_fts et triggers 8F/8G intouchés (garde FTS).
 *
 * Usage :
 *   DATABASE_URL=file:/home/z/my-project/db/custom.db npx tsx scripts/apply-phase8D-migration.ts
 *   DATABASE_URL=file:/home/z/my-project/db/test-custom.db npx tsx scripts/apply-phase8D-migration.ts
 *
 * Idempotent ×2 : tables/indexes IF NOT EXISTS + colonnes garde pragma.
 */
import { readFileSync } from 'fs'
import path from 'path'

const COLUMNS_8D: [string, string][] = [
  ['whatsappNumber', 'TEXT'],
  ['deviceModel', 'TEXT'],
  ['deviceOs', 'TEXT'],
  ['lastKnownLocation', 'TEXT'],
  ['lastKnownIp', 'TEXT'],
]

async function main() {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    // --- Partie 1 : tables/index (SQL pur idempotent) ---
    const sqlPath = path.resolve(__dirname, '..', 'deploy-vps', 'phase8D-migration.sql')
    const raw = readFileSync(sqlPath, 'utf8')
    const chunks = raw
      .split(/^[ \t]*--[ \t]*-->[ \t]*$/m)
      .map((c) =>
        c
          .split('\n')
          .filter((line) => !line.trim().startsWith('--'))
          .join('\n')
          .trim(),
      )
      .filter((c) => c.length > 0)

    let executed = 0
    for (const chunk of chunks) {
      const first = chunk.toUpperCase()
      if (first.startsWith('PRAGMA') || first.startsWith('BEGIN') || first.startsWith('COMMIT')) continue
      // Garde FTS (INC-8B-0) : toute instruction DROP/DELETE sur clients_fts serait rejetée.
      if (/DROP\s+(TABLE|TRIGGER|INDEX)|clients_fts/i.test(chunk)) {
        throw new Error(`[8D-migration] garde FTS : instruction interdite détectée : ${chunk.slice(0, 80)}`)
      }
      await db.$executeRawUnsafe(chunk)
      executed++
    }
    console.log(`[8D-migration] statements tables/index exécutés : ${executed}`)

    // --- Partie 2 : colonnes User (garde pragma_table_info — idempotent ×2) ---
    const existing = (await db.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM pragma_table_info('User')`,
    )) as { name: string }[]
    const have = new Set(existing.map((r) => r.name))
    let added = 0
    for (const [col, typ] of COLUMNS_8D) {
      if (have.has(col)) {
        console.log(`[8D-migration] colonne déjà présente : User.${col} (skip — idempotent)`)
        continue
      }
      await db.$executeRawUnsafe(`ALTER TABLE "User" ADD COLUMN "${col}" ${typ}`)
      added++
      console.log(`[8D-migration] colonne ajoutée : User.${col} ${typ}`)
    }

    // --- Vérifications ---
    const tables = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM sqlite_master WHERE type='table' AND name='UserConsent'`,
    )) as { c: bigint }[]
    const idx = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM sqlite_master WHERE type='index' AND name LIKE 'UserConsent%'`,
    )) as { c: bigint }[]
    const ftsCount = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM clients_fts`,
    )) as { c: bigint }[]
    const clientCount = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM "Client"`,
    )) as { c: bigint }[]
    console.log(`[8D-migration] table UserConsent : ${Number(tables[0]?.c ?? 0)}/1 · index 8D : ${Number(idx[0]?.c ?? 0)}/3`)
    console.log(`[8D-migration] colonnes User 8D ajoutées : ${added}/5`)
    console.log(`[8D-migration] garde FTS : clients_fts=${Number(ftsCount[0]?.c ?? 0)} / Client=${Number(clientCount[0]?.c ?? 0)}`)
  } finally {
    await db.$disconnect()
  }
}

void main().catch((e) => {
  console.error('[8D-migration] ÉCHEC', e)
  process.exit(1)
})
