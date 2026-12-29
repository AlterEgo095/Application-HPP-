/**
 * Service documents (Phase 4 §2.1/2.4) — upload sécurisé, download streamé,
 * soft delete. Toute upload passe ici (staff ET portail).
 *
 * Sécurité (§2.4, verrouillée) :
 * - MIME par magic bytes (jamais le header Content-Type) — .exe renommé .pdf → 400
 * - Taille max : PDF 10 Mo, image 5 Mo, autre 10 Mo → 413
 * - Nom original JAMAIS dans le path : uploads/<clientId>/<docType>/<uuid>.<ext> (interdit 8)
 * - Path traversal impossible : sanitize + résolution sous uploadsRoot()
 * - isInternal=true jamais exposé portail ; download streamé + audit (jamais statique nginx)
 * - ClamAV si disponible (clamscan) — infecté → 400 + suppression
 */
import path from 'path'
import { randomUUID } from 'crypto'
import { mkdirSync, writeFileSync, unlinkSync, statSync, readFileSync } from 'fs'
import { execFile } from 'child_process'
import { HttpError } from '@/lib/hpp-errors'
import { uploadsRoot, relPath } from '@/lib/hpp-storage'

// ---------- Types ----------
export const DOC_TYPES = [
  'BILL_OF_LADING', 'AWB', 'CUSTOMS', 'RECEIPT', 'PACKING_LIST', 'QUOTE_PDF', 'INVOICE_PDF', 'MESSAGE_ATTACHMENT', 'OTHER',
] as const
export type DocType = (typeof DOC_TYPES)[number]

const MAX_PDF_BYTES = 10 * 1024 * 1024 // 10 Mo
const MAX_IMAGE_BYTES = 5 * 1024 * 1024 // 5 Mo
const MAX_OTHER_BYTES = 10 * 1024 * 1024

// ---------- Magic bytes (signature réelle, pas le Content-Type) ----------
export type DetectedMime =
  | 'application/pdf'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/zip'
  | 'application/x-elf'
  | 'application/x-msdownload'
  | 'application/octet-stream'

/** Détecte le vrai type par signature bytes — bloque les exécutables déguisés. */
export function detectMime(head: Uint8Array): DetectedMime {
  const b = head
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf' // %PDF-
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png'
  if (b.length >= 12 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp' // WEBP à l'offset 8
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'application/zip' // PK.. (docx/xlsx renommés)
  if (b.length >= 4 && b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) return 'application/x-elf' // ELF (Linux bin)
  if (b.length >= 2 && b[0] === 0x4d && b[1] === 0x5a) return 'application/x-msdownload' // MZ (Windows exe/dll)
  return 'application/octet-stream'
}

const ALLOWED_MIME: DetectedMime[] = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

function extFor(mime: DetectedMime): string {
  switch (mime) {
    case 'application/pdf': return 'pdf'
    case 'image/jpeg': return 'jpg'
    case 'image/png': return 'png'
    case 'image/webp': return 'webp'
    default: return 'bin'
  }
}

// ---------- ClamAV ----------
/** Scan ClamAV si clamscan disponible (asynchrone, ~1-3 s). Infecté → HttpError 400. */
export function scanWithClamAV(absPath: string): Promise<{ scanned: boolean; infected: boolean; detail?: string }> {
  return new Promise((resolve) => {
    execFile('clamscan', ['--no-summary', '--stdout', absPath], { timeout: 30_000 }, (err, stdout) => {
      if (err && typeof (err as { code?: number }).code === 'number') {
        const code = (err as { code?: number }).code
        if (code === 1) return resolve({ scanned: true, infected: true, detail: stdout.trim() }) // virus trouvé
        if (code === 2) return resolve({ scanned: false, infected: false, detail: 'clamscan error' }) // erreur outil
      }
      resolve({ scanned: true, infected: false })
    })
  })
}

export function clamAvailable(): boolean {
  try {
    statSync('/usr/bin/clamscan')
    return true
  } catch {
    return false
  }
}

// ---------- Upload ----------
export interface UploadDocumentInput {
  clientId: string
  docType: DocType
  data: Uint8Array
  originalName?: string // stocké en title (affichage) — JAMAIS dans le path
  shipmentId?: string
  orderId?: string
  invoiceId?: string
  isInternal?: boolean
  uploadedById?: string
}

export interface StoredDocument {
  id: string
  uuid: string
  clientId: string
  docType: string
  title: string | null
  path: string // relatif sous uploadsRoot()
  mimeType: string
  sizeBytes: number
  isInternal: boolean
}

/** Validation + écriture + scan ClamAV + insert DB. Retourne la ligne Document créée. */
export async function uploadDocument(input: UploadDocumentInput): Promise<StoredDocument> {
  if (input.data.byteLength === 0) {
    throw new HttpError(400, 'EMPTY_FILE', 'Fichier vide')
  }
  if (!(DOC_TYPES as readonly string[]).includes(input.docType)) {
    throw new HttpError(400, 'INVALID_DOC_TYPE', `Type de document invalide : ${input.docType}`)
  }
  const mime = detectMime(input.data.subarray(0, 16))
  if (!ALLOWED_MIME.includes(mime)) {
    throw new HttpError(400, 'INVALID_MIME', `Type de fichier non autorisé (détecté : ${mime})`)
  }
  const limit = mime === 'application/pdf' ? MAX_PDF_BYTES : MAX_IMAGE_BYTES
  if (input.data.byteLength > limit) {
    throw new HttpError(413, 'FILE_TOO_LARGE', `Fichier trop volumineux (max ${limit / 1024 / 1024} Mo)`)
  }

  // Path structuré, nom original jamais utilisé (interdit 8)
  const uuid = randomUUID()
  const rel = path.join(input.clientId, input.docType, `${uuid}.${extFor(mime)}`)
  const root = uploadsRoot()
  const absPath = resolveUnderRoot(root, rel)

  mkdirSync(path.dirname(absPath), { recursive: true })
  writeFileSync(absPath, input.data)

  try {
    // ClamAV (si installé) — infecté → suppression + 400
    if (clamAvailable()) {
      const scan = await scanWithClamAV(absPath)
      if (scan.infected) {
        unlinkSync(absPath)
        throw new HttpError(400, 'FILE_INFECTED', 'Fichier rejeté : analyse antivirus positive')
      }
    }

    const { db } = await import('@/lib/db')
    const doc = await db.document.create({
      data: {
        uuid,
        clientId: input.clientId,
        shipmentId: input.shipmentId,
        orderId: input.orderId,
        invoiceId: input.invoiceId,
        docType: input.docType,
        title: sanitizeTitle(input.originalName),
        path: relPath(root, absPath),
        mimeType: mime,
        sizeBytes: input.data.byteLength,
        isInternal: input.isInternal ?? false,
        uploadedById: input.uploadedById,
      },
    })
    return doc
  } catch (e) {
    // nettoyage si la DB a échoué (le fichier ne doit pas rester orphelin)
    if (!(e instanceof HttpError)) {
      try { unlinkSync(absPath) } catch { /* déjà parti */ }
    }
    throw e
  }
}

/** Titre d'affichage : sanitizé (sans path, sans caractères de contrôle), max 120. */
export function sanitizeTitle(name?: string | null): string | null {
  if (!name) return null
  const base = name.split(/[\\/]/).pop() ?? name // pas de path complet
  const clean = base.replace(/[\u0000-\u001f<>:"|?*]/g, '').trim()
  return clean.slice(0, 120) || null
}

/** Résolution stricte sous la racine — path traversal → 400 (défense en profondeur). */
export function resolveUnderRoot(root: string, rel: string): string {
  const abs = path.resolve(root, rel)
  const normalizedRoot = path.resolve(root)
  if (!abs.startsWith(normalizedRoot + path.sep)) {
    throw new HttpError(400, 'PATH_TRAVERSAL', 'Chemin de fichier invalide')
  }
  return abs
}

// ---------- Téléchargement ----------
export interface DownloadableDoc {
  path: string
  mimeType: string
  title: string | null
  docType: string
  uuid: string
}

/** Lit le fichier pour le stream — vérifie la résolution sous la racine. */
export function readDocumentFile(rel: string): Buffer {
  const abs = resolveUnderRoot(uploadsRoot(), rel)
  const st = statSync(abs, { throwIfNoEntry: false })
  if (!st || !st.isFile()) throw new HttpError(404, 'FILE_NOT_FOUND', 'Fichier absent du stockage')
  return readFileSync(abs)
}

/** Nom de fichier pour Content-Disposition (sanitizé, jamais le path). */
export function downloadFilename(doc: DownloadableDoc): string {
  const ext = doc.path.split('.').pop() ?? 'bin'
  const base = sanitizeTitle(doc.title) ?? `${doc.docType.toLowerCase()}-${doc.uuid.slice(0, 8)}`
  return `${base.replace(/[^\w.-]+/g, '_').slice(0, 80)}.${ext}`
}

// ---------- Soft delete ----------
export async function archiveDocument(docId: string, actorId: string): Promise<void> {
  const { db } = await import('@/lib/db')
  await db.document.update({ where: { id: docId }, data: { archivedAt: new Date() } })
  const { writeAuditLog } = await import('@/lib/hpp-audit')
  await writeAuditLog({ actorId, action: 'DELETE', entity: 'Document', entityId: docId, meta: { soft: true } })
}
