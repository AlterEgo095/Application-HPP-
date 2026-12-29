/**
 * Export/import CSV (Phase 2 §3.1) — échappement anti-injection formules Excel
 * (interdit 22) : toute cellule commençant par = + - @ ou tab est préfixée par '.
 */

/** Échappe une cellule CSV. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ''
  let s = String(v)
  // Injection de formules : =CMD("..."), +1, -2, @SUM(...) — préfixe apostrophe.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  // Guillemets + retours ligne : entoure de guillemets et double les guillemets internes.
  if (/["\n\r,;]/.test(s)) s = `"${s.replace(/"/g, '""')}"`
  return s
}

/** Construit un CSV complet (header + rows). */
export function csvBuild(header: string[], rows: unknown[][]): string {
  const lines = [header.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))]
  return lines.join('\r\n') + '\r\n'
}

/** Nom de fichier export : clients-YYYYMMDD-HHMMSS.csv. */
export function exportFileName(prefix = 'clients', now = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${prefix}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.csv`
}

/** Colonnes obligatoires de l'import : nom, email, phone. */
export function parseImportCsv(text: string): { rows: { nom: string; email: string; phone: string }[]; errors: string[] } {
  const errors: string[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '')
  if (lines.length === 0) return { rows: [], errors: ['Fichier vide'] }
  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase())
  const idx = {
    nom: header.findIndex((h) => ['nom', 'name'].includes(h)),
    email: header.findIndex((h) => ['email', 'mail'].includes(h)),
    phone: header.findIndex((h) => ['phone', 'telephone', 'tel', 'contact'].includes(h)),
  }
  if (idx.nom === -1) return { rows: [], errors: ['Colonne "nom" manquante dans le header'] }
  const rows: { nom: string; email: string; phone: string }[] = []
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i])
    const nom = (cells[idx.nom] ?? '').trim()
    if (!nom) {
      errors.push(`Ligne ${i + 1} : nom vide, ignorée`)
      continue
    }
    const email = idx.email >= 0 ? (cells[idx.email] ?? '').trim().toLowerCase() : ''
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      errors.push(`Ligne ${i + 1} : email invalide (${email})`)
      continue
    }
    rows.push({ nom, email, phone: idx.phone >= 0 ? (cells[idx.phone] ?? '').trim() : '' })
  }
  return { rows, errors }
}

/** Découpe une ligne CSV en respectant les guillemets. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (inQuotes) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') {
        inQuotes = false
      } else {
        cur += c
      }
    } else if (c === '"') {
      inQuotes = true
    } else if (c === ',') {
      out.push(cur)
      cur = ''
    } else {
      cur += c
    }
  }
  out.push(cur)
  return out
}
