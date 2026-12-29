/**
 * Récupération DB devPhase 8C — custom.db corrompue (SQLITE_CORRUPT Tree 40).
 * Stratégie : recopie ligne-à-ligne vers une DB neuve, tolérance d'erreur par
 * table + journalisation. Aucune perte silencieuse : tout échec est tracé.
 * Usage : node scripts/db-recover-phase8c.mjs <src> <dst>
 */
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'

const [src, dst] = process.argv.slice(2)
if (!src || !dst) {
  console.error('Usage: node scripts/db-recover-phase8c.mjs <src> <dst>')
  process.exit(1)
}

const source = new DatabaseSync(src, { readOnly: true })
const target = new DatabaseSync(dst)
target.exec('PRAGMA foreign_keys = OFF')

const report = { tables: [], failed: [], indexes: [], triggers: [], orphans: [] }

// 1. Schéma : tables (dans l'ordre, sans sqlite_sequence géré automatiquement)
const objs = source
  .prepare("SELECT name, type, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'trigger' THEN 2 ELSE 3 END")
  .all()

for (const o of objs) {
  try {
    if (o.type === 'table') target.exec(o.sql)
  } catch (e) {
    report.failed.push({ name: o.name, type: o.type, err: e.message })
  }
}

// 2. Données : copie ligne-à-ligne avec rollback par batch si échec
for (const o of objs.filter((x) => x.type === 'table')) {
  if (report.failed.some((f) => f.name === o.name)) continue
  let count = 0
  let skipped = 0
  let firstErr = null
  try {
    const rows = source.prepare(`SELECT * FROM "${o.name}"`).all()
    if (rows.length === 0) {
      report.tables.push({ name: o.name, rows: 0, skipped: 0 })
      continue
    }
    const cols = Object.keys(rows[0])
    const placeholders = cols.map((c) => `@c_${cols.indexOf(c)}`).join(', ')
    const colList = cols.map((c) => `"${c}"`).join(', ')
    const insert = target.prepare(`INSERT INTO "${o.name}" (${colList}) VALUES (${placeholders})`)
    target.exec('BEGIN')
    try {
      for (const row of rows) {
        const params = {}
        cols.forEach((c, i) => {
          params[`@c_${i}`] = row[c]
        })
        try {
          insert.run(params)
          count++
        } catch (rowErr) {
          skipped++
          if (!firstErr) firstErr = rowErr.message.slice(0, 200)
        }
      }
      target.exec('COMMIT')
    } catch (e) {
      target.exec('ROLLBACK')
      throw e
    }
    report.tables.push({ name: o.name, rows: count, skipped, firstError: firstErr })
  } catch (e) {
    report.failed.push({ name: o.name, type: 'data', err: e.message.slice(0, 200) })
    report.tables.push({ name: o.name, rows: count, skipped, error: true, firstError: firstErr })
  }
}

// 3. Index / triggers / views (après données)
for (const o of objs.filter((x) => x.type !== 'table')) {
  try {
    target.exec(o.sql)
    if (o.type === 'index') report.indexes.push(o.name)
    else report.triggers.push(o.name)
  } catch (e) {
    report.failed.push({ name: o.name, type: o.type, err: e.message.slice(0, 200) })
  }
}

// 4. Audit des orphelins (FK désormais vérifiables)
const fkCheck = target.prepare('PRAGMA foreign_key_check').all()
report.orphans = fkCheck.map((o) => ({ table: o.table, rowid: o.rowid, parent: o.parent }))

target.exec('PRAGMA foreign_keys = ON')
source.close()
target.close()

writeFileSync('backups/db-recover-report.json', JSON.stringify(report, null, 2))
const totalRows = report.tables.reduce((a, t) => a + t.rows, 0)
const totalSkip = report.tables.reduce((a, t) => a + (t.skipped || 0), 0)
console.log(`Récupéré : ${report.tables.length} tables, ${totalRows} lignes, ${totalSkip} lignes sautées`)
console.log(`Objets : ${report.indexes.length} index, ${report.triggers.length} triggers`)
console.log(`Orphelins FK : ${report.orphans.length}`)
console.log(`Échecs : ${report.failed.length}`)
for (const f of report.failed) console.log(`  - ${f.type} ${f.name}: ${f.err}`)
console.log('Rapport : backups/db-recover-report.json')
