/**
 * hpp-mailer — couche email HPP (Phase 8G — D-P8G-1/6=A).
 *
 * MODE DORMANT : sans SMTP_HOST configuré, aucun envoi n'a lieu — les rows
 * EmailLog restent PENDING (file) et le cron daily retente (max 3, < 24 h).
 * JAMAIS d'envoi automatique hors action explicite staff (confirmation modal
 * côté UI) — chaque send = createEmailLog (PENDING) puis sendEmailLog.
 *
 * Sécurité (§7 8G) :
 * - Audit EMAIL_LOGGED / EMAIL_SENT / EMAIL_FAILED — METADATA ONLY (jamais
 *   le body, jamais les destinataires complets dans le meta).
 * - Body HTML sanitizé côté serveur (DOMPurify via isomorphic-dompurify).
 * - Attachments : PDFs FIGÉS uniquement (Quote.pdfPath / Invoice.pdfPath —
 *   immuabilité D-P3-4) + documents ; max 5 fichiers, total ≤ 25 Mo.
 * - Aucun secret ni destinataire en log (convention D-P3-9).
 *
 * NB : nodemailer = dépendance ratifiée 8G (D-P8G-9, import dynamique non
 * tracé par Turbopack → outputFileTracingIncludes dans next.config.ts).
 */
import path from 'path'
import { statSync } from 'fs'
import { db } from '@/lib/db'
import { writeAuditLog } from '@/lib/hpp-audit'
import { uploadsRoot, invoicesRoot } from '@/lib/hpp-storage'

export const MAX_ATTACHMENTS = 5
export const MAX_TOTAL_ATTACHMENTS_BYTES = 25 * 1024 * 1024 // 25 Mo

/** SMTP configuré ? (aucune valeur d'environnement exposée). */
export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_FROM)
}

// ---------- Sanitization (body HTML) ----------

/** Sanitize le body HTML côté serveur (DOMPurify) — anti-XSS stockage/envoi. */
export function sanitizeEmailBody(html: string): string {
  // isomorphic-dompurify (déjà présente) — profil HTML strict
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const DOMPurify = require('isomorphic-dompurify') as { sanitize: (s: string, c?: Record<string, unknown>) => string }
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
}

// ---------- Templates (5, valeurs échappées) ----------

export type TemplateKey = 'QUOTE_SENT' | 'INVOICE_ISSUED' | 'SHIPMENT_IN_TRANSIT' | 'SHIPMENT_DELIVERED' | 'CUSTOM'

const TEMPLATES: Record<Exclude<TemplateKey, 'CUSTOM'>, { subject: string; body: string }> = {
  QUOTE_SENT: {
    subject: 'HPP — Votre devis {{number}} est disponible',
    body: `<p>Bonjour {{clientName}},</p><p>Votre devis <strong>{{number}}</strong> ({{total}} {{currency}}) est disponible dans votre portail HPP.</p><p>Vous pouvez l'accepter ou le refuser depuis votre espace.</p><p>Cordialement,<br/>L'équipe HPP</p>`,
  },
  INVOICE_ISSUED: {
    subject: 'HPP — Facture {{number}} émise',
    body: `<p>Bonjour {{clientName}},</p><p>Votre facture <strong>{{number}}</strong> d'un montant de {{total}} {{currency}} est disponible. Échéance : {{dueAt}}.</p><p>Cordialement,<br/>L'équipe HPP</p>`,
  },
  SHIPMENT_IN_TRANSIT: {
    subject: 'HPP — Colis {{number}} en transit',
    body: `<p>Bonjour {{clientName}},</p><p>Votre colis <strong>{{number}}</strong> est en route vers {{destination}}.</p><p>Suivi disponible dans votre portail HPP.</p><p>Cordialement,<br/>L'équipe HPP</p>`,
  },
  SHIPMENT_DELIVERED: {
    subject: 'HPP — Colis {{number}} livré',
    body: `<p>Bonjour {{clientName}},</p><p>Votre colis <strong>{{number}}</strong> a été livré. Merci de votre confiance.</p><p>Cordialement,<br/>L'équipe HPP</p>`,
  },
}

function escapeHtml(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** Rendu d'un template — TOUTES les valeurs sont échappées (anti-injection). */
export function renderTemplate(key: TemplateKey, vars: Record<string, string>): { subject: string; body: string } {
  if (key === 'CUSTOM') {
    return { subject: escapeHtml(vars.subject ?? 'Notification HPP'), body: sanitizeEmailBody(vars.body ?? '') }
  }
  const t = TEMPLATES[key]
  const safe = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, escapeHtml(String(v ?? ''))]))
  return {
    subject: t.subject.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => safe[k] ?? m),
    body: sanitizeEmailBody(t.body.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => safe[k] ?? m)),
  }
}

// ---------- Résolution des attachments (PDFs figés uniquement) ----------

export interface AttachmentRef {
  name?: string
  mimeType?: string
  size?: number
  documentId?: string
  quoteId?: string
  invoiceId?: string
}

export interface ResolvedAttachment {
  filename: string
  absPath: string
  sizeBytes: number
}

/**
 * Résout les pièces jointes : PDFs FIGÉS uniquement (immutabilité D-P3-4).
 * Racines routées : documents → uploadsRoot() · Quote/Invoice → invoicesRoot()
 * (pdfPath stocké avec préfixe `invoices/`). Max 5 fichiers, total ≤ 25 Mo.
 * Lève HttpError(400) si référence inconnue / non-PDF / quota dépassé.
 */
export async function resolveAttachments(attachments: AttachmentRef[] | null | undefined): Promise<ResolvedAttachment[]> {
  if (!attachments?.length) return []
  if (attachments.length > MAX_ATTACHMENTS) {
    throw Object.assign(new Error('Trop de pièces jointes (max 5)'), { status: 400 })
  }
  const resolved: ResolvedAttachment[] = []
  let total = 0
  for (const a of attachments) {
    let absPath: string | null = null
    let filename = a.name ?? 'document.pdf'
    if (a.documentId) {
      const doc = await db.document.findUnique({ where: { id: a.documentId }, select: { path: true, mimeType: true, sizeBytes: true } })
      if (!doc) throw Object.assign(new Error('Pièce jointe introuvable'), { status: 400 })
      if (doc.mimeType !== 'application/pdf') throw Object.assign(new Error('Seuls les PDFs sont autorisés'), { status: 400 })
      absPath = path.join(uploadsRoot(), doc.path)
      filename = filename || 'document.pdf'
    } else if (a.quoteId) {
      const q = await db.quote.findUnique({ where: { id: a.quoteId }, select: { number: true, pdfPath: true } })
      if (!q?.pdfPath) throw Object.assign(new Error('PDF du devis indisponible'), { status: 400 })
      absPath = path.join(invoicesRoot(), q.pdfPath.replace(/^invoices\//, ''))
      filename = filename || `${q.number}.pdf`
    } else if (a.invoiceId) {
      const inv = await db.invoice.findUnique({ where: { id: a.invoiceId }, select: { number: true, pdfPath: true } })
      if (!inv?.pdfPath) throw Object.assign(new Error('PDF de la facture indisponible'), { status: 400 })
      absPath = path.join(invoicesRoot(), inv.pdfPath.replace(/^invoices\//, ''))
      filename = filename || `${inv.number}.pdf`
    } else {
      throw Object.assign(new Error('Référence de pièce jointe invalide'), { status: 400 })
    }
    let size = 0
    try {
      size = statSync(absPath).size
    } catch {
      throw Object.assign(new Error('Pièce jointe introuvable sur disque'), { status: 400 })
    }
    total += size
    if (total > MAX_TOTAL_ATTACHMENTS_BYTES) {
      throw Object.assign(new Error('Pièces jointes trop volumineuses (max 25 Mo)'), { status: 400 })
    }
    resolved.push({ filename, absPath, sizeBytes: size })
  }
  return resolved
}

// ---------- EmailLog (file) ----------

export interface CreateEmailLogInput {
  to: string
  cc?: string | null
  subject: string
  body: string
  attachments?: AttachmentRef[] | null
  sentBy: string
}

/**
 * Crée un EmailLog PENDING (file) + audit EMAIL_LOGGED (metadata only —
 * jamais le body ni le destinataire complet). Aucun envoi automatique ici.
 */
export async function createEmailLog(input: CreateEmailLogInput) {
  const row = await db.emailLog.create({
    data: {
      from: process.env.SMTP_FROM ?? 'hpp@hpph.net',
      to: input.to,
      cc: input.cc ?? null,
      subject: input.subject,
      body: sanitizeEmailBody(input.body),
      attachments: input.attachments?.length ? JSON.stringify(input.attachments) : null,
      status: 'PENDING',
      sentBy: input.sentBy,
    },
  })
  await writeAuditLog({
    actorId: input.sentBy,
    action: 'EMAIL_LOGGED',
    entity: 'EmailLog',
    entityId: row.id,
    meta: { status: 'PENDING', attachmentCount: input.attachments?.length ?? 0 },
  })
  return row
}

export interface SendEmailLogResult {
  ok: boolean
  status: 'SENT' | 'FAILED' | 'PENDING'
  error?: string
}

/** Transporteur (singleton — import dynamique non tracé par Turbopack). */
let transporter: { sendMail: (opts: Record<string, unknown>) => Promise<{ messageId?: string }> } | null = null
async function getTransporter() {
  if (transporter) return transporter
  const nodemailer = (await import('nodemailer')) as unknown as { createTransport: (o: Record<string, unknown>) => { sendMail: (opts: Record<string, unknown>) => Promise<{ messageId?: string }> } }
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  })
  return transporter
}

/**
 * Tente l'envoi d'un EmailLog : dormant → reste PENDING (ok:false, aucun
 * changement) ; succès → SENT + sentAt + audit EMAIL_SENT ; échec → FAILED
 * + error (sans secret) + audit EMAIL_FAILED. Ne lève jamais (D-P3-9).
 */
export async function sendEmailLog(id: string): Promise<SendEmailLogResult> {
  try {
    const log = await db.emailLog.findUnique({ where: { id } })
    if (!log) return { ok: false, status: 'FAILED', error: 'EmailLog introuvable' }
    if (!smtpConfigured()) return { ok: false, status: 'PENDING', error: 'SMTP non configuré (mode dormant)' }
    const attachments: ResolvedAttachment[] = []
    if (log.attachments) {
      try {
        const refs = JSON.parse(log.attachments) as AttachmentRef[]
        attachments.push(...(await resolveAttachments(refs)))
      } catch (e) {
        const err = (e as Error).message
        await db.emailLog.update({ where: { id }, data: { status: 'FAILED', error: err.slice(0, 200) } })
        await writeAuditLog({ action: 'EMAIL_FAILED', entity: 'EmailLog', entityId: id, meta: { reason: 'attachments' } })
        return { ok: false, status: 'FAILED', error: err }
      }
    }
    const t = await getTransporter()
    await t.sendMail({
      from: log.from,
      to: log.to,
      ...(log.cc ? { cc: log.cc } : {}),
      subject: log.subject,
      html: log.body,
      attachments: attachments.map((a) => ({ filename: a.filename, path: a.absPath })),
    })
    await db.emailLog.update({ where: { id }, data: { status: 'SENT', sentAt: new Date(), error: null } })
    await writeAuditLog({ action: 'EMAIL_SENT', entity: 'EmailLog', entityId: id, meta: { attachmentCount: attachments.length } })
    return { ok: true, status: 'SENT' }
  } catch (err) {
    const msg = (err as Error).message?.slice(0, 200) ?? 'Erreur SMTP'
    try {
      await db.emailLog.update({ where: { id }, data: { status: 'FAILED', error: msg } })
      await writeAuditLog({ action: 'EMAIL_FAILED', entity: 'EmailLog', entityId: id, meta: { reason: 'smtp' } })
    } catch (e2) {
      console.error('[mailer] update FAILED impossible', e2)
    }
    return { ok: false, status: 'FAILED', error: msg }
  }
}

export interface RetryEmailsResult {
  retried: number
  sent: number
  failed: number
  markedFailed: number
  emailsPending: number
  dormant: boolean
}

/**
 * Drain cron daily de la file : PENDING, < 24 h, retryCount < 3 (batch 20).
 * Chaque tentative incrémente retryCount ; au-delà de 3 → FAILED définitif.
 * DORMANT si SMTP non configuré : rien n'est touché (comportement attendu).
 */
export async function retryPendingEmails(): Promise<RetryEmailsResult> {
  const dormant = !smtpConfigured()
  if (dormant) {
    const pending = await db.emailLog.count({ where: { status: 'PENDING' } })
    return { retried: 0, sent: 0, failed: 0, markedFailed: 0, emailsPending: pending, dormant: true }
  }
  const batch = await db.emailLog.findMany({
    where: { status: 'PENDING', createdAt: { gte: new Date(Date.now() - 24 * 3600_000) }, retryCount: { lt: 3 } },
    orderBy: { createdAt: 'asc' },
    take: 20,
    select: { id: true, retryCount: true },
  })
  let sent = 0
  let failed = 0
  let markedFailed = 0
  for (const b of batch) {
    await db.emailLog.update({ where: { id: b.id }, data: { retryCount: { increment: 1 } } })
    const r = await sendEmailLog(b.id)
    if (r.status === 'SENT') sent++
    else {
      failed++
      const next = b.retryCount + 1
      if (next >= 3) {
        await db.emailLog.update({ where: { id: b.id }, data: { status: 'FAILED', error: r.error ?? 'Max retries atteint' } })
        markedFailed++
      }
    }
  }
  const emailsPending = await db.emailLog.count({ where: { status: 'PENDING' } })
  return { retried: batch.length, sent, failed, markedFailed, emailsPending, dormant: false }
}
