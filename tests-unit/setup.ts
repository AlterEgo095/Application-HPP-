/**
 * Setup global des tests unitaires Vitest.
 *
 * Vitest ne charge pas le fichier .env du projet : on FORCE DATABASE_URL ici
 * AVANT tout import de src/lib/db.ts (PrismaClient est instancié à l'import du
 * module et lit l'URL de façon eagerly via `datasources` explicite — D-P3-8).
 * Les tests utilisent une DB SQLite DÉDIÉE (db/test-custom.db) — jamais la DB
 * de dev ni la prod. L'import de db est donc DYNAMIQUE (après le forçage).
 */
if (!process.env.DATABASE_URL?.includes('test-custom.db')) {
  process.env.DATABASE_URL = 'file:/home/z/my-project/db/test-custom.db'
}
// Object.assign : NODE_ENV est typé read-only par next-env.d.ts (erreur TS à l'écriture directe)
if (!process.env.NODE_ENV) Object.assign(process.env, { NODE_ENV: 'test' })
process.env.HPP_AUTH_SECRET ??= 'hpp-test-secret-key-min-24-chars!!'
process.env.HPP_UPLOAD_DIR ??= '/tmp/hpp-test-storage/uploads'
process.env.HPP_INVOICE_DIR ??= '/tmp/hpp-test-storage/invoices'

const { applySqlitePragmas } = await import('@/lib/db')
await applySqlitePragmas()

export {} // module marker (top-level await)
