import { PrismaClient, Prisma } from '@prisma/client'

export { Prisma }

/**
 * SQLite : connection_limit=1 (recommandation Prisma pour SQLite) — sérialise les
 * requêtes/transactions sur une connexion unique : zéro SQLITE_BUSY, zéro deadlock,
 * numérotation FAC sans trou garantie même sous concurrence. socket_timeout étendu
 * pour les transactions contenant la génération PDF (§7.1 Phase 3).
 */
function sqliteUrlWithLimits(url: string | undefined): string | undefined {
  if (!url || !url.startsWith('file:')) return url
  if (url.includes('connection_limit')) return url
  const sep = url.includes('?') ? '&' : '?'
  return `${url}${sep}connection_limit=1&socket_timeout=20000&pool_timeout=20000`
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    datasources: { db: { url: sqliteUrlWithLimits(process.env.DATABASE_URL) } },
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db

// Contraintes critiques §7.3 : WAL + busy_timeout + foreign_keys (une fois par process)
let pragmasApplied = false
export async function applySqlitePragmas() {
  if (pragmasApplied) return
  try {
    // journal_mode renvoie un résultat → $queryRawUnsafe ; les autres → $executeRawUnsafe
    await db.$queryRawUnsafe('PRAGMA journal_mode=WAL;')
    await db.$queryRawUnsafe('PRAGMA busy_timeout=5000;')
    await db.$executeRawUnsafe('PRAGMA foreign_keys=ON;')
    pragmasApplied = true
  } catch (e) {
    console.error('[db] pragmas error', e)
  }
}
