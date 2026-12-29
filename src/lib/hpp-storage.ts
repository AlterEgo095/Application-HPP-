/**
 * Stockage serveur des documents commerciaux (Phase 3 §3.16).
 * - Devis : <uploads>/<clientId>/quote/<uuid>.pdf (figé à SENT)
 * - Factures : <invoices>/<year>/<seq>.pdf (figé à ISSUED, chemin SANS UUID — basé sur le numéro légal)
 * - PDF VOID : <invoices>/<year>/<seq>-VOID.pdf (D-P3-4)
 * Les racines sont configurables par env (HPP_UPLOAD_DIR / HPP_INVOICE_DIR) —
 * valeurs par défaut : relatif au process (VPS : /opt/HPP-APP/uploads et /opt/HPP-APP/invoices).
 */
import path from 'path'
import { mkdirSync, chmodSync, writeFileSync, statSync, readFileSync } from 'fs'
import { createHash } from 'crypto'
import { HttpError } from './hpp-errors'

export function uploadsRoot(): string {
  return path.resolve(process.env.HPP_UPLOAD_DIR ?? path.join(process.cwd(), 'uploads'))
}

export function invoicesRoot(): string {
  return path.resolve(process.env.HPP_INVOICE_DIR ?? path.join(process.cwd(), 'invoices'))
}

export function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true })
}

/** Chemin relatif (portable) d'un fichier sous une racine. */
export function relPath(root: string, abs: string): string {
  return path.relative(path.resolve(root), abs).split(path.sep).join('/')
}

export interface FrozenFile {
  absPath: string
  relPath: string
  sha256: string
  sizeBytes: number
}

/**
 * Écrit un PDF figé : écriture une seule fois, puis chmod 0444 (lecture seule OS, §7.2).
 * Toute réécriture d'un chemin déjà figé → HttpError 403 PDF_ALREADY_FROZEN.
 */
export function writeFrozenPdf(root: string, rel: string, data: Uint8Array): FrozenFile {
  const absPath = resolveStoredPath(root, rel)
  if (statSync(absPath, { throwIfNoEntry: false })) {
    throw new HttpError(403, 'PDF_ALREADY_FROZEN', `Le PDF existe déjà et est figé : ${rel}`)
  }
  ensureDir(path.dirname(absPath))
  writeFileSync(absPath, data)
  try {
    chmodSync(absPath, 0o444)
  } catch {
    // chmod non critique (certains FS le refusent) — l'immuabilité applicative reste garantie
  }
  const sha256 = createHash('sha256').update(data).digest('hex')
  return {
    absPath,
    relPath: rel,
    sha256,
    sizeBytes: data.byteLength,
  }
}

/** Hash sha256 d'un fichier figé (vérification d'altération — LEGAL_COMPLIANCE). */
export function sha256File(absPath: string): string {
  return createHash('sha256').update(readFileSync(absPath)).digest('hex')
}

/** Racine d'un chemin relatif stocké en DB (pdfPath/voidPdfPath/proofPath). */
export function resolveStoredPath(root: string, rel: string): string {
  if (path.isAbsolute(rel)) return rel
  return path.join(path.resolve(root), rel)
}
