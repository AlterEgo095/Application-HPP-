/**
 * Runner de migration phase8F — applique deploy-vps/phase8F-migration.sql à
 * une DB SQLite via Prisma ($executeRawUnsafe, un statement par marqueur).
 *
 * Usage :
 *   DATABASE_URL=file:/home/z/my-project/db/custom.db npx tsx scripts/apply-phase8F-migration.ts
 *   DATABASE_URL=file:/home/z/my-project/db/test-custom.db npx tsx scripts/apply-phase8F-migration.ts
 *
 * Le fichier SQL contient les marqueurs `-- -->` entre chaque statement.
 * PRAGMA / BEGIN / COMMIT sont ignorés (autocommit Prisma — la prod passe par
 * sqlite3 CLI qui, lui, exécute le fichier entier avec la transaction).
 * L'ALTER gardé (lastActivityAt) est documenté dans le fichier mais exécuté
 * HORS parser (db push local / script de déploiement prod).
 *
 * Idempotent ×2 : IF NOT EXISTS partout + backfill DELETE/INSERT.
 */
import { readFileSync } from 'fs'
import path from 'path'

async function main() {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    const sqlPath = path.resolve(__dirname, '..', 'deploy-vps', 'phase8F-migration.sql')
    const raw = readFileSync(sqlPath, 'utf8')
    // Split sur les marqueurs -- --> puis nettoie chaque chunk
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
      if (chunk.toUpperCase().startsWith('ALTER TABLE')) continue // gardé : db push local / script prod
      await db.$executeRawUnsafe(chunk)
      executed++
    }

    // Vérifications
    const tables = (await db.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM sqlite_master WHERE type IN ('table','trigger') AND name LIKE '%fts%' OR name LIKE 'client_8f%' OR name LIKE 'clients_fts%' ORDER BY name`,
    )) as { name: string }[]
    const ftsCount = (await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT COUNT(*) as c FROM clients_fts`)) as { c: bigint }[]
    const clientCount = (await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT COUNT(*) as c FROM "Client"`)) as { c: bigint }[]
    const nullCount = (await db.$queryRawUnsafe<{ c: bigint }[]>(
      `SELECT COUNT(*) as c FROM "Client" WHERE "lastActivityAt" IS NULL`,
    )) as { c: bigint }[]
    console.log(`[8F-migration] statements exécutés : ${executed}`)
    console.log(`[8F-migration] objets FTS/triggers : ${tables.map((t) => t.name).join(', ')}`)
    console.log(`[8F-migration] clients_fts=${Number(ftsCount[0]?.c ?? 0)} / Client=${Number(clientCount[0]?.c ?? 0)} / lastActivityAt NULL=${Number(nullCount[0]?.c ?? 0)}`)
  } finally {
    await db.$disconnect()
  }
}

void main().catch((e) => {
  console.error('[8F-migration] ÉCHEC', e)
  process.exit(1)
})
