/**
 * Phase 8A — Templates de documents + signature scellée + en-têtes sanitizés.
 *
 * - `resolveDocumentContext(docType)` : template ACTIVE (1 max/docType) + signature +
 *   HTML en-tête/pied. **Fallback strict** : aucun template actif ⇒ `null` ⇒ le PDF
 *   utilise le rendu historique Phase 3 à l'octet près.
 * - `sanitizeTemplateHtml()` : DOMPurify serveur — whitelist stricte de balises inline
 *   (pas de script/style/img/iframe ; le logo passe par `logoUrl` scellé).
 * - `htmlToPdfLines()` : convertit le HTML sanitizé en lignes PDF stylées (gras/italique/
 *   souligné) — sortie utilisée par hpp-pdf.tsx (react-pdf ne rend pas d'HTML arbitraire).
 * - `verifySignatureSeal()` : sha256 du fichier re-calculé à CHAQUE rendu — mismatch
 *   ⇒ HttpError 500 SIGNATURE_SEAL_BROKEN (émission bloquée, zéro document signé douteux).
 * - `prewarmDocumentContext()` : à appeler HORS transaction SQLite (D-P7.5-8, comme le
 *   cache société) avant toute émission/annulation/envoi figeant un PDF.
 *
 * Immuabilité (interdit 5) : ce module n'affecte QUE les rendus futurs ; les PDFs
 * déjà émis (pdfPath figé) sont servis depuis le disque et jamais régénérés.
 */
import DOMPurify from 'isomorphic-dompurify'
import { createHash, randomUUID } from 'crypto'
import { readFileSync, statSync } from 'fs'
import path from 'path'
import { db } from '@/lib/db'
import { HttpError } from '@/lib/hpp-errors'
import { resolveStoredPath, uploadsRoot } from '@/lib/hpp-storage'

export const DOC_TYPES = ['QUOTE', 'INVOICE', 'ANNEX'] as const
export type DocType = (typeof DOC_TYPES)[number]

export const SIGNATURE_ROLES = ['DIRECTRICE', 'COMMERCIAL', 'OPERATIONS'] as const
export type SignatureRole = (typeof SIGNATURE_ROLES)[number]

// ---------- Layout (JSON stocké dans DocumentTemplate.layout) ----------

export interface TemplateLayout {
  showLogo: boolean
  /** Couleur d'accent (brand/tableaux) — hex. null = bleu historique #0B5FFF. */
  accentColor: string | null
  /** Bandeau « DOCUMENT A COMPLETER » NIF/RCCM (B-7) — true = comportement historique. */
  showNifBanner: boolean
  /** Pied de page légal société (NIF/RCCM/site) — true = comportement historique. */
  showLegalFooter: boolean
  /** Bloc « Modalités de paiement acceptées ». */
  showPaymentMethods: boolean
  /** Mention CGV. */
  showCgv: boolean
  /** Bloc signature : image + libellé. null = pas de signature. */
  signature: { label: string | null; heightPt: number } | null
}

export const DEFAULT_LAYOUT: TemplateLayout = {
  showLogo: true,
  accentColor: null,
  showNifBanner: true,
  showLegalFooter: true,
  showPaymentMethods: true,
  showCgv: true,
  signature: null,
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/

/** Parse + valide le JSON layout (les valeurs invalides retombent sur le défaut). */
export function parseTemplateLayout(raw: string | null | undefined): TemplateLayout {
  if (!raw) return { ...DEFAULT_LAYOUT }
  try {
    const j = JSON.parse(raw) as Partial<TemplateLayout>
    const sig = j.signature && typeof j.signature === 'object'
      ? {
          label: typeof j.signature.label === 'string' && j.signature.label.trim() ? j.signature.label.trim().slice(0, 80) : null,
          heightPt: Math.min(90, Math.max(28, Number(j.signature.heightPt) || 46)),
        }
      : null
    return {
      showLogo: j.showLogo !== false,
      accentColor: typeof j.accentColor === 'string' && HEX_RE.test(j.accentColor) ? j.accentColor : null,
      showNifBanner: j.showNifBanner !== false,
      showLegalFooter: j.showLegalFooter !== false,
      showPaymentMethods: j.showPaymentMethods !== false,
      showCgv: j.showCgv !== false,
      signature: sig,
    }
  } catch {
    return { ...DEFAULT_LAYOUT }
  }
}

// ---------- Contexte résolu (entrées des renderers PDF) ----------

export interface DocumentContext {
  templateId: string
  templateName: string
  templateVersion: number
  layout: TemplateLayout
  /** HTML sanitizé du bandeau d'en-tête additionnel (null = aucun). */
  headerHtml: string | null
  /** HTML sanitizé des lignes de pied additionnelles (null = aucune). */
  footerHtml: string | null
  /** Signature scellée à appliquer (null = aucune). */
  signature: { imagePath: string; imageHash: string; label: string | null } | null
  /** Override logo — chemin absolu vérifié sous uploads/logos/ (null = logo historique). */
  logoAbsPath: string | null
}

/**
 * Résout le contexte document pour un docType. HORS transaction SQLite.
 * Retourne `null` si aucun template ACTIVE ⇒ fallback historique intégral.
 */
export async function resolveDocumentContext(docType: DocType): Promise<DocumentContext | null> {
  const template = await db.documentTemplate.findFirst({
    where: { docType, status: 'ACTIVE' },
    orderBy: { updatedAt: 'desc' },
  })
  if (!template) return null
  const layout = parseTemplateLayout(template.layout)
  let signature: DocumentContext['signature'] = null
  if (template.signatureId && layout.signature) {
    const sig = await db.documentSignature.findFirst({ where: { id: template.signatureId, isActive: true } })
    if (sig) signature = { imagePath: sig.imagePath, imageHash: sig.imageHash, label: layout.signature.label }
  }
  return {
    templateId: template.id,
    templateName: template.name,
    templateVersion: template.version,
    layout,
    headerHtml: template.headerHtml ? sanitizeTemplateHtml(template.headerHtml) : null,
    footerHtml: template.footerHtml ? sanitizeTemplateHtml(template.footerHtml) : null,
    signature,
    logoAbsPath: template.logoUrl ? resolveSealedLogo(template.logoUrl) : null,
  }
}

/** Pré-chauffe le contexte document AVANT une transaction SQLite (rendus PDF imbriqués). */
export async function prewarmDocumentContext(docType: DocType): Promise<void> {
  await resolveDocumentContext(docType).catch(() => {
    // non critique : le rendu retombera sur le fallback historique
  })
}

// ---------- Sceaux sha256 ----------

/** Chemin absolu d'une signature (relatif type `signatures/<uuid>.png` sous uploadsRoot()). */
export function signatureAbsPath(imagePath: string): string {
  return resolveStoredPath(uploadsRoot(), imagePath)
}

/**
 * Vérifie le sceau sha256 d'une signature à partir du fichier disque.
 * Mismatch ou fichier manquant ⇒ HttpError 500 (blocage émission).
 */
export function verifySignatureSeal(imagePath: string, expectedHash: string, name?: string): void {
  const abs = signatureAbsPath(imagePath)
  if (!statSync(abs, { throwIfNoEntry: false })) {
    throw new HttpError(500, 'SIGNATURE_SEAL_BROKEN', `Signature « ${name ?? imagePath} » introuvable sur le stockage — émission bloquée`)
  }
  const actual = createHash('sha256').update(readFileSync(abs)).digest('hex')
  if (actual !== expectedHash) {
    throw new HttpError(500, 'SIGNATURE_SEAL_BROKEN', `Sceau sha256 de la signature « ${name ?? imagePath} » invalide — émission bloquée`)
  }
}

/** Résout un logo scellé — STRICTEMENT sous uploads/logos/ (anti-traversal), fichier existant. */
export function resolveSealedLogo(logoUrl: string): string | null {
  const clean = logoUrl.replace(/^\/+/, '')
  if (!clean.startsWith('logos/') || clean.includes('..')) return null
  if (!/^[a-zA-Z0-9._-]+$/.test(clean.slice('logos/'.length))) return null
  const abs = resolveStoredPath(uploadsRoot(), clean)
  return statSync(abs, { throwIfNoEntry: false }) ? abs : null
}

// ---------- Sanitization HTML (DOMPurify serveur) ----------

const ALLOWED_TAGS = [
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 'span', 'div',
  'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'small', 'sub', 'sup', 'hr', 'a',
]
const ALLOWED_ATTR = ['href']

/** Sanitize un HTML d'en-tête/pied — whitelist stricte, aucune URL d'image, max 4000 chars. */
export function sanitizeRichText(html: string): string {
  if (!html) return ''
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'a', 'span', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'code', 'pre'],
    ALLOWED_ATTR: ['href', 'title', 'target', 'rel'],
  })
    .trim()
    .slice(0, 4000)
}

export function sanitizeTemplateHtml(html: string): string {
  const trimmed = String(html ?? '').slice(0, 4000)
  return DOMPurify.sanitize(trimmed, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    KEEP_CONTENT: true,
  })
}

// ---------- HTML sanitizé → lignes PDF (gras / italique / souligné) ----------

export interface PdfTextSegment {
  text: string
  bold: boolean
  italic: boolean
  underline: boolean
}

export interface PdfHeaderLine {
  segments: PdfTextSegment[]
  size: number // taille de police pt
  bold: boolean // gras de base (h1-h4, li puce?)
  align: 'left' | 'center'
}

const MAX_HEADER_LINES = 12
const MAX_LINE_CHARS = 220

/**
 * Convertit un HTML DÉJÀ SANITIZÉ en lignes PDF stylées.
 * Balises de bloc → saut de ligne ; b/strong/i/em/u → marqueurs de style ;
 * entités décodées ; variables {{...}} substituées avec échappement texte.
 */
export function htmlToPdfLines(sanitizedHtml: string, vars: Record<string, string>): PdfHeaderLine[] {
  // 1. Marqueurs de style (\u0001 bold, \u0002 italic, \u0003 underline)
  let s = sanitizedHtml
    .replace(/<(b|strong)[^>]*>/gi, '\u0001')
    .replace(/<\/(b|strong)>/gi, '\u0001')
    .replace(/<(i|em)[^>]*>/gi, '\u0002')
    .replace(/<\/(i|em)>/gi, '\u0002')
    .replace(/<u[^>]*>/gi, '\u0003')
    .replace(/<\/u>/gi, '\u0003')
  // 2. Sauts de lignes des balises de bloc
  s = s.replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-4]|li|ul|ol|a|span|small|sub|sup)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<h1[^>]*>/gi, '').replace(/<h2[^>]*>/gi, '').replace(/<h3[^>]*>/gi, '').replace(/<h4[^>]*>/gi, '')
    .replace(/<(p|div|span|a|small|sub|sup)[^>]*>/gi, '')
    .replace(/<hr\s*\/?>/gi, '\n\u2014\u2014\u2014\n')
    .replace(/<[^>]+>/g, '') // toute balise résiduelle (sécurité)
  // 3. Entités
  s = s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d) => {
      const code = Number(d)
      return code > 0 && code < 0x10000 ? String.fromCharCode(code) : ''
    })
  // 4. Substitution des variables (texte brut — pas de contexte HTML, aucune injection possible)
  s = s.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key: string) => {
    const v = vars[key]
    return v === undefined ? '' : String(v).replace(/\s*\n\s*/g, ' ')
  })
  // 5. Nettoyage caractères non WinAnsi (cohérence avec sanitize() du module PDF)
  s = s.replace(/[\u2260-\u22FF\u2190-\u21FF\u2600-\u27BF]/g, '').replace(/\u00A0/g, ' ')

  // 6. Découpe en lignes → segments stylés
  const lines: PdfHeaderLine[] = []
  for (const rawLine of s.split('\n')) {
    const line = rawLine.replace(/\s+/g, ' ').trim()
    if (!line) continue
    if (lines.length >= MAX_HEADER_LINES) break
    const segments: PdfTextSegment[] = []
    let bold = false
    let italic = false
    let underline = false
    let cur = ''
    let truncated = false
    for (const ch of line) {
      if (ch === '\u0001') {
        if (cur) { segments.push({ text: cur, bold, italic, underline }); cur = '' }
        bold = !bold
        continue
      }
      if (ch === '\u0002') {
        if (cur) { segments.push({ text: cur, bold, italic, underline }); cur = '' }
        italic = !italic
        continue
      }
      if (ch === '\u0003') {
        if (cur) { segments.push({ text: cur, bold, italic, underline }); cur = '' }
        underline = !underline
        continue
      }
      if (cur.length < MAX_LINE_CHARS) cur += ch
      else truncated = true
    }
    if (cur) segments.push({ text: cur + (truncated ? '…' : ''), bold, italic, underline })
    lines.push({ segments, size: 8.5, bold: false, align: 'left' })
  }
  return lines
}

// ---------- Variables disponibles dans les templates ----------

export interface TemplateVarSource {
  client?: { name?: string | null; email?: string | null; address?: string | null; nif?: string | null; rccm?: string | null; phone?: string | null } | null
  document: { kind: 'QUOTE' | 'INVOICE'; reference: string | null; total: number; currency: string; totalFormatted: string; date: Date | string | null }
  company: { name: string; nif: string | null; rccm: string | null; address: string; phone: string; email: string; website: string }
}

/** Construit la map de variables {{...}} — valeurs texte brut (échappées au rendu). */
export function buildTemplateVariables(src: TemplateVarSource): Record<string, string> {
  const d = src.document
  const dateStr = d.date ? new Date(d.date).toLocaleDateString('fr-FR', { year: 'numeric', month: 'long', day: 'numeric' }) : ''
  const vars: Record<string, string> = {
    'date.today': dateStr,
    'company.name': src.company.name,
    'company.nif': src.company.nif ?? '',
    'company.rccm': src.company.rccm ?? '',
    'company.address': src.company.address,
    'company.phone': src.company.phone,
    'company.email': src.company.email,
    'company.website': src.company.website,
    'invoice.reference': d.kind === 'INVOICE' ? (d.reference ?? '') : '',
    'invoice.total': d.kind === 'INVOICE' ? String(d.total) : '',
    'invoice.totalFormatted': d.kind === 'INVOICE' ? d.totalFormatted : '',
    'quote.reference': d.kind === 'QUOTE' ? (d.reference ?? '') : '',
    'quote.total': d.kind === 'QUOTE' ? String(d.total) : '',
    'quote.totalFormatted': d.kind === 'QUOTE' ? d.totalFormatted : '',
    'document.reference': d.reference ?? '',
    'document.totalFormatted': d.totalFormatted,
  }
  if (src.client) {
    vars['client.name'] = src.client.name ?? ''
    vars['client.email'] = src.client.email ?? ''
    vars['client.address'] = src.client.address ?? ''
    vars['client.nif'] = src.client.nif ?? ''
    vars['client.rccm'] = src.client.rccm ?? ''
    vars['client.phone'] = src.client.phone ?? ''
  }
  return vars
}

// ---------- Upload signature scellée (Phase 8A §3.4) ----------

export const SIGNATURE_MAX_BYTES = 1024 * 1024 // 1 Mo (plan §3.4)
export const SIGNATURE_MIN_WIDTH = 800 // PNG ≥ 800 px (dép. direction §7)

export interface ParsedPng {
  width: number
  height: number
  /** true si le PNG peut porter de la transparence (alpha ou palette+tRNS). */
  hasAlpha: boolean
}

/** Parse IHDR + présence tRNS — suffisant pour valider un PNG de signature. */
export function parsePngHeader(buf: Uint8Array): ParsedPng | null {
  const b = Buffer.from(buf)
  // signature PNG 8 octets + length(4) + 'IHDR'(4) + data(13)
  if (b.length < 33) return null
  if (b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47 || b[4] !== 0x0d || b[5] !== 0x0a || b[6] !== 0x1a || b[7] !== 0x0a) return null
  if (b.readUInt32BE(8) !== 13 || b.toString('ascii', 12, 16) !== 'IHDR') return null
  const width = b.readUInt32BE(16)
  const height = b.readUInt32BE(20)
  const colorType = b[25]
  if (width <= 0 || height <= 0) return null
  let hasAlpha = colorType === 4 || colorType === 6
  if (colorType === 3) {
    // palette : transparence uniquement si un chunk tRNS existe (scan borné)
    let off = 8
    while (off + 8 <= b.length) {
      const len = b.readUInt32BE(off)
      const type = b.toString('ascii', off + 4, off + 8)
      if (type === 'tRNS') { hasAlpha = true; break }
      off += 12 + len
    }
  }
  return { width, height, hasAlpha }
}

export interface UploadedSignature {
  id: string
  name: string
  role: string
  imagePath: string
  imageHash: string
  sizeBytes: number
  widthPx: number
  heightPx: number
}

/**
 * Valide + fige + enregistre une signature (PNG fond transparent, ≥800 px, ≤1 Mo).
 * - magic bytes PNG obligatoires (jamais le Content-Type)
 * - transparence obligatoire (colorType 4/6 ou palette+tRNS)
 * - fichier figé 0444 sous uploads/signatures/<uuid>.png + sceau sha256
 * - JAMAIS supprimée ensuite (archivage isActive=false uniquement)
 */
export async function saveSignatureUpload(
  bytes: Uint8Array,
  meta: { name: string; role: string },
  actor: { sub: string; role: string },
): Promise<UploadedSignature> {
  const name = meta.name.trim().slice(0, 80)
  if (!name) throw new HttpError(400, 'SIGNATURE_NAME_REQUIRED', 'Nom de la signature requis')
  const role = SIGNATURE_ROLES.includes(meta.role as SignatureRole) ? meta.role : 'DIRECTRICE'
  if (bytes.byteLength === 0) throw new HttpError(400, 'FILE_EMPTY', 'Fichier vide')
  if (bytes.byteLength > SIGNATURE_MAX_BYTES) throw new HttpError(413, 'FILE_TOO_LARGE', 'Signature : max 1 Mo')
  const png = parsePngHeader(bytes)
  if (!png) throw new HttpError(400, 'INVALID_PNG', 'Signature : PNG invalide (magic bytes)')
  if (png.width < SIGNATURE_MIN_WIDTH) {
    throw new HttpError(400, 'PNG_TOO_SMALL', `Signature : largeur minimale ${SIGNATURE_MIN_WIDTH} px (reçu : ${png.width} px)`)
  }
  if (png.height < 100) throw new HttpError(400, 'PNG_TOO_FLAT', 'Signature : hauteur minimale 100 px')
  if (!png.hasAlpha) throw new HttpError(400, 'PNG_NO_ALPHA', 'Signature : fond transparent requis (PNG alpha)')
  const { writeFrozenPdf } = await import('@/lib/hpp-storage')
  const rel = `signatures/${randomUUID()}.png`
  const frozen = writeFrozenPdf(uploadsRoot(), rel, bytes)
  const sig = await db.documentSignature.create({
    data: {
      name,
      role,
      imagePath: frozen.relPath,
      imageHash: frozen.sha256,
      sizeBytes: frozen.sizeBytes,
      widthPx: png.width,
      heightPx: png.height,
      createdBy: actor.sub,
    },
  })
  const { writeAuditLog } = await import('@/lib/hpp-audit')
  await writeAuditLog({
    actorId: actor.sub, actorRole: actor.role, action: 'SIGNATURE_UPLOADED', entity: 'DocumentSignature', entityId: sig.id,
    meta: { name, role, sha256: frozen.sha256, widthPx: png.width, heightPx: png.height, sizeBytes: frozen.sizeBytes },
  })
  return {
    id: sig.id, name: sig.name, role: sig.role, imagePath: sig.imagePath, imageHash: sig.imageHash,
    sizeBytes: sig.sizeBytes, widthPx: sig.widthPx, heightPx: sig.heightPx,
  }
}
