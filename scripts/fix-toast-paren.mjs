/**
 * Fixer Chantier 0 — retire la parenthèse fermante excédentaire laissée par le
 * codemod toast juste après chaque appel converti (toast(... / toast.error(...).
 * Scan équilibré des parenthèses avec respect des strings / template literals.
 */
import { readFileSync, writeFileSync } from 'fs'

const FILES = [
  'src/components/gestion/security-section.tsx',
  'src/components/hpp/staff/staff-detail-sheet.tsx',
  'src/components/hpp/staff/staff-create-sheet.tsx',
  'src/components/hpp/staff/password-reveal-dialog.tsx',
  'src/app/gestion/reports/page.tsx',
  'src/app/gestion/audit/page.tsx',
  'src/app/gestion/clients/page.tsx',
  'src/app/gestion/clients/[id]/page.tsx',
  'src/app/gestion/more/page.tsx',
  'src/app/gestion/more/settings/page.tsx',
  'src/app/gestion/more/system/page.tsx',
  'src/app/gestion/more/users/page.tsx',
  'src/app/gestion/more/tags/page.tsx',
  'src/app/gestion/my-clients/page.tsx',
  'src/app/gestion/pipeline/page.tsx',
  'src/app/(auth)/login/page.tsx',
  'src/app/gestion/followups/page.tsx',
]

/** Trouve l'index du `)` fermant correspondant au `(` d'ouverture (strings respectées). */
function closeParen(src, openIdx) {
  let depth = 0
  let inStr = null
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i]
    if (inStr) {
      if (ch === '\\') { i++; continue }
      if (ch === inStr) inStr = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; continue }
    if (ch === '(') depth++
    if (ch === ')') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

let total = 0
for (const f of FILES) {
  let src = readFileSync(f, 'utf8')
  let out = ''
  let i = 0
  let count = 0
  while (i < src.length) {
    // Cherche `toast(` ou `toast.error(` (pas toast.success etc.)
    const r = src.indexOf('toast(', i)
    const er = src.indexOf('toast.error(', i)
    let p = -1
    let nameLen = 0
    if (r !== -1 && (er === -1 || r < er)) { p = r; nameLen = 5 }
    else if (er !== -1) { p = er; nameLen = 11 }
    else { out += src.slice(i); break }
    // garde-fou : doit être un appel réel (précédé d'un non-identifiant)
    const prev = p > 0 ? src[p - 1] : ''
    if (/[A-Za-z0-9_$.]/.test(prev)) { // ex: xxx.toast( → copie tel quel et avance
      out += src.slice(i, p + nameLen)
      i = p + nameLen
      continue
    }
    out += src.slice(i, p)
    const openIdx = p + nameLen - 1 // index du '('
    const closeIdx = closeParen(src, openIdx)
    if (closeIdx === -1) { out += src.slice(p, p + nameLen); i = p + nameLen; continue }
    out += src.slice(p, closeIdx + 1)
    if (src[closeIdx + 1] === ')') {
      count++ // parenthèse excédentaire — supprimée
      i = closeIdx + 2
    } else {
      i = closeIdx + 1
    }
  }
  if (count > 0) {
    writeFileSync(f, out)
    total += count
    console.log(`OK ${count} paren(s) excédentaire(s) retirée(s) → ${f}`)
  } else {
    console.log(`RIEN ${f}`)
  }
}
console.log(`TOTAL: ${total} parenthèses retirées`)
