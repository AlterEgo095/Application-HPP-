/**
 * Runner de migration phase8B — applique deploy-vps/phase8B-migration.sql à
 * une DB SQLite via Prisma ($executeRawUnsafe, un statement par marqueur).
 *
 * Usage :
 *   npx tsx scripts/apply-phase8B-migration.ts                         (dev)
 *   DATABASE_URL=file:/home/z/my-project/db/test-custom.db npx tsx scripts/apply-phase8B-migration.ts
 *
 * ⚠ INVARIANT R-8B-0 : `prisma db push` INTERDIT (dropperait les tables
 * virtuelles FTS5 — INC-8B-0). Évolution de schéma = SQL versionné + ce
 * runner + `prisma generate` uniquement.
 *
 * Idempotent ×2 : IF NOT EXISTS partout.
 */
import { readFileSync } from 'fs'
import path from 'path'

async function main() {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    const sqlPath = path.resolve(__dirname, '..', 'deploy-vps', 'phase8B-migration.sql')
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
      await db.$executeRawUnsafe(chunk)
      executed++
    }

    const tables = (await db.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM sqlite_master WHERE type='table' AND name IN ('Container','ContainerGroup','GroupMember') ORDER BY name`,
    )) as { name: string }[]
    console.log(`[8B-migration] statements exécutés : ${executed}`)
    console.log(`[8B-migration] tables 8B : ${tables.map((t) => t.name).join(', ')}`)
    // FTS toujours intact (garde R-8B-0)
    const fts = (await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT COUNT(*) as c FROM clients_fts`)) as { c: bigint }[]
    const clients = (await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT COUNT(*) as c FROM "Client"`)) as { c: bigint }[]
    console.log(`[8B-migration] FTS intact : clients_fts=${Number(fts[0]?.c ?? 0)} / Client=${Number(clients[0]?.c ?? 0)}`)
  } finally {
    await db.$disconnect()
  }
}

void main().catch((e) => {
  console.error('[8B-migration] ÉCHEC', e)
  process.exit(1)
})
