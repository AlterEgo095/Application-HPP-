/**
 * Runner idempotent des migrations Phase 8 (8G + 8D + colonnes 8D/8D2).
 *
 * INVARIANTS (INC-8B-0) : `prisma db push` INTERDIT — ce runner est le seul
 * chemin d'application des migrations SQL versionnées en local/dev.
 * - Garde FTS : SELECT COUNT(*) FROM clients_fts avant/après — toute variation = ABORT.
 * - Garde pragma_table_info : chaque ALTER n'est appliqué que si la colonne absente.
 * - Migrations tables : exécutées ×2 pour preuve d'idempotence.
 * - integrity_check final obligatoire.
 *
 * Usage : bun scripts/apply-phase8-migrations.ts [--db file:/chemin/custom.db]
 * (défaut : DATABASE_URL du .env, sinon file:./db/custom.db)
 */
import { Database } from 'bun:sqlite'
import { readFileSync, existsSync } from 'fs'
import { resolve } from 'path'

// ---------- Résolution DB ----------
function resolveDbPath(): string {
  const argIdx = process.argv.indexOf('--db')
  if (argIdx > -1 && process.argv[argIdx + 1]) return process.argv[argIdx + 1].replace(/^file:/, '')
  // .env minimal parser (DATABASE_URL uniquement)
  const envPath = resolve(import.meta.dir, '../.env')
  if (existsSync(envPath)) {
    const m = readFileSync(envPath, 'utf8').match(/^DATABASE_URL=(.+)$/m)
    if (m) return m[1].trim().replace(/^file:/, '')
  }
  return resolve(import.meta.dir, '../db/custom.db')
}

const dbPath = resolve(process.cwd(), resolveDbPath())
console.log(`[runner] DB cible : ${dbPath}`)
if (!existsSync(dbPath)) {
  console.error('[runner] ❌ DB absente — abort')
  process.exit(1)
}
const db = new Database(dbPath)
db.exec('PRAGMA foreign_keys = OFF') // DDL — cohérence assurée par les FK déclarées

// ---------- Garde FTS ----------
function ftsCount(): number {
  const has = db.query("SELECT count(*) c FROM sqlite_master WHERE type='table' AND name='clients_fts'").get() as { c: number }
  if (!has.c) return -1 // FTS absente (recréée par la migration 8G)
  return (db.query('SELECT COUNT(*) c FROM clients_fts').get() as { c: number }).c
}
const ftsBefore = ftsCount()
console.log(`[runner] FTS avant : ${ftsBefore}`)

// ---------- Garde pragma ----------
function hasColumn(table: string, column: string): boolean {
  const rows = db.query(`SELECT name FROM pragma_table_info('${table}')`).all() as { name: string }[]
  return rows.some((r) => r.name === column)
}

function addColumn(table: string, column: string, ddl: string): void {
  if (hasColumn(table, column)) {
    console.log(`[runner]   = ${table}.${column} (présente)`)
    return
  }
  db.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${ddl}`)
  console.log(`[runner]   + ${table}.${column}`)
}

// ---------- 1. Migrations SQL versionnées ×2 (tables, idempotentes) ----------
const migrations = [
  'deploy-vps/phase8G-migration.sql',
  'deploy-vps/phase8D-migration.sql',
] as const
for (const f of migrations) {
  const sql = readFileSync(resolve(import.meta.dir, '..', f), 'utf8')
  for (let i = 1; i <= 2; i++) {
    db.exec(sql) // idempotent (IF NOT EXISTS) — passe 2 = no-op prouvé
    console.log(`[runner] ${f} passe ${i} OK`)
  }
}

// ---------- 2. Colonnes guardées (8D + 8D2 — pragma_table_info) ----------
console.log('[runner] Colonnes 8C (tables pré-existantes) :')
addColumn('Notification', 'category', "TEXT NOT NULL DEFAULT 'SYSTEM'")
console.log('[runner] Colonnes 8D :')
addColumn('Client', 'lastActivityAt', 'DATETIME')
addColumn('User', 'whatsappNumber', 'TEXT')
addColumn('User', 'deviceModel', 'TEXT')
addColumn('User', 'deviceOs', 'TEXT')
addColumn('User', 'lastKnownLocation', 'TEXT')
addColumn('User', 'lastKnownIp', 'TEXT')
console.log('[runner] Colonnes 8D-2 :')
addColumn('User', 'analyticsSessionCount', 'INTEGER NOT NULL DEFAULT 0')
addColumn('User', 'analyticsLastActionAt', 'DATETIME')
console.log('[runner] Colonnes 8H-2 :')
addColumn('MassMessage', 'meetingAt', 'DATETIME')

// ---------- 3. Garde FTS après + intégrité ----------
const ftsAfter = ftsCount()
console.log(`[runner] FTS après : ${ftsAfter}`)
if (ftsBefore >= 0 && ftsAfter !== ftsBefore) {
  console.error(`[runner] ❌ GARDE FTS VIOLÉE : ${ftsBefore} → ${ftsAfter} — ABORT`)
  process.exit(1)
}
const integrity = (db.query('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check
if (integrity !== 'ok') {
  console.error(`[runner] ❌ integrity_check : ${integrity} — ABORT`)
  process.exit(1)
}

// ---------- Résumé ----------
const tables = (db.query("SELECT count(*) c FROM sqlite_master WHERE type='table'").get() as { c: number }).c
console.log(`[runner] ✅ Terminé — integrity ok · ${tables} tables · FTS ${ftsAfter < 0 ? 'recréée' : `${ftsAfter} lignes`}`)
db.close()
