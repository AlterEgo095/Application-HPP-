/**
 * Phase 8G-1 (restauration FS) — Envoi d'email composé in-app (D-P8G-1/6=A).
 *
 * POST : compose + send — createEmailLog (row PENDING, file) puis sendEmailLog.
 * MODE DORMANT : sans SMTP configuré, status reste 'PENDING' (file) — c'est le
 * comportement attendu (cron daily retente, D-P8G-6=A). JAMAIS d'envoi
 * automatique : l'UI impose la confirmation en 2 étapes avant l'appel.
 *
 * Sécurité : withGestion ADMIN/COMMERCIAL (OPERATIONS → 403) · rate limit
 * gestion-email 10/min/user · audit EMAIL_LOGGED/EMAIL_SENT/EMAIL_FAILED géré
 * DANS la lib mailer (metadata only — jamais le body ni les destinataires).
 * Attachments : PDFs figés uniquement, max 5 (validation zod ici, résolution
 * disque dans la lib au moment de l'envoi).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withGestion } from '@/lib/hpp-rbac'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { errorResponse, HttpError } from '@/lib/hpp-errors'
import { createEmailLog, sendEmailLog } from '@/lib/hpp-mailer'

export const dynamic = 'force-dynamic'

const attachmentSchema = z.object({
  documentId: z.string().min(1).optional(),
  quoteId: z.string().min(1).optional(),
  invoiceId: z.string().min(1).optional(),
  name: z.string().min(1).max(200).optional(),
})

const sendSchema = z.object({
  to: z.string().email(),
  cc: z.string().email().optional(),
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(20000),
  templateKey: z
    .enum(['QUOTE_SENT', 'INVOICE_ISSUED', 'SHIPMENT_IN_TRANSIT', 'SHIPMENT_DELIVERED', 'CUSTOM'])
    .optional(),
  attachments: z.array(attachmentSchema).max(5).optional(),
})

export async function POST(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  try {
    if (!(await checkRateLimit('gestion-email', g.session.sub))) {
      return NextResponse.json({ error: 'Trop de requêtes. Réessayez dans une minute.' }, { status: 429 })
    }
    const parsed = sendSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      throw new HttpError(400, 'INVALID_BODY', 'Requête invalide (to, subject, body requis)')
    }
    const { to, cc, subject, body, attachments } = parsed.data
    // templateKey est validé mais non persisté (EmailLog n'a pas de colonne
    // dédiée — le rendu template est fait côté composer avant l'envoi).
    const row = await createEmailLog({
      to,
      cc,
      subject,
      body,
      attachments: attachments ?? null,
      sentBy: g.session.sub,
    })
    const send = await sendEmailLog(row.id)
    return NextResponse.json({ ok: true, id: row.id, status: send.status })
  } catch (e) {
    return errorResponse(e)
  }
}
