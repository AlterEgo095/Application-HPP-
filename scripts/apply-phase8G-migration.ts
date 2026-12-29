/**
 * Runner de migration phase8G — applique deploy-vps/phase8G-migration.sql
 * (reconstitué depuis sqlite_master local : pré-requis 8F triggers client_8f_*
 * + tables 8G EmailLog/NoteComment/NoteReaction + 7 index + 2 triggers
 * note_8g_*). 100% idempotent (IF NOT EXISTS partout) — exécutable ×2.
 *
 * La colonne Client.lastActivityAt (pré-requis 8F des triggers) est ajoutée
 * ICI avec garde pragma_table_info AVANT les triggers (SQLite n'a pas
 * ADD COLUMN IF NOT EXISTS ; CREATE TRIGGER valide les colonnes référencées).
 *
 * INVARIANT : `prisma db push` INTERDIT (INC-8B-0) — migrations 100% ADDITIVES,
 * aucun DROP/DELETE — clients_fts et triggers 8F/8G intouchés (garde FTS).
 *
 * Usage :
 *   DATABASE_URL=file:/home/z/my-project/db/custom.db npx tsx scripts/apply-phase8G-migration.ts
 *   DATABASE_URL=file:/home/z/my-project/db/test-custom.db npx tsx scripts/apply-phase8G-migration.ts
 */
import { readFileSync } from 'fs'
import path from 'path'

/** Colonne 8F pré-requise aux triggers client_8f_* (garde pragma). */
const COLUMN_8F: [string, string][] = [['lastActivityAt', 'DATETIME']]

async function main() {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    // --- Partie 0 : colonne Client.lastActivityAt (garde pragma_table_info) ---
    const clientCols = (await db.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM pragma_table_info('Client')`,
    )) as { name: string }[]
    const haveCols = new Set(clientCols.map((r) => r.name))
    for (const [col, typ] of COLUMN_8F) {
      if (haveCols.has(col)) {
        console.log(`[8G-migration] colonne déjà présente : Client.${col} (skip — idempotent)`)
        continue
      }
      await db.$executeRawUnsafe(`ALTER TABLE "Client" ADD COLUMN "${col}" ${typ}`)
      console.log(`[8G-migration] colonne ajoutée : Client.${col} ${typ}`)
    }

    // --- Partie 1 : tables/index/triggers (SQL pur idempotent, chunks -->) ---
    const sqlPath = path.resolve(__dirname, '..', 'deploy-vps', 'phase8G-migration.sql')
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
        throw new Error(`[8G-migration] garde FTS : instruction interdite détectée : ${chunk.slice(0, 80)}`)
      }
      await db.$executeRawUnsafe(chunk)
      executed++
    }
    console.log(`[8G-migration] statements exécutés : ${executed}`)

    // --- Vérifications ---
    const tables = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM sqlite_master WHERE type='table' AND name IN ('EmailLog','NoteComment','NoteReaction')`,
    )) as { c: bigint }[]
    const idx = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM sqlite_master WHERE type='index' AND name LIKE 'EmailLog%' || '' OR name LIKE 'NoteComment%' OR name LIKE 'NoteReaction%'`,
    )) as { c: bigint }[]
    const trg = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM sqlite_master WHERE type='trigger' AND (name LIKE 'note_8g%' OR name LIKE 'client_8f%')`,
    )) as { c: bigint }[]
    const ftsCount = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM clients_fts`,
    )) as { c: bigint }[]
    const clientCount = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM "Client"`,
    )) as { c: bigint }[]
    console.log(`[8G-migration] tables 8G : ${Number(tables[0]?.c ?? 0)}/3 · index 8G : ${Number(idx[0]?.c ?? 0)}/7 · triggers 8F+8G : ${Number(trg[0]?.c ?? 0)}/12`)
    console.log(`[8G-migration] garde FTS : clients_fts=${Number(ftsCount[0]?.c ?? 0)} / Client=${Number(clientCount[0]?.c ?? 0)}`)
  } finally {
    await db.$disconnect()
  }
}

void main().catch((e) => {
  console.error('[8G-migration] ÉCHEC', e)
  process.exit(1)
})
