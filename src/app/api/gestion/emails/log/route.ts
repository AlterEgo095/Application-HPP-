/**
 * Phase 8G-1 (restauration FS) — Journal des emails composés (D-P8G-1=A).
 *
 * GET : liste paginée/filtrée — SÉLECTION MÉTADATA ONLY : le body n'est JAMAIS
 * renvoyé (§7 8G — pas de PII en masse dans les réponses API). Filtres :
 * status (PENDING|SENT|FAILED), to (contient), sentBy, dateFrom/dateTo,
 * limit (défaut 50, max 100) + offset. Ordre createdAt desc.
 *
 * Sécurité : withGestion ADMIN/COMMERCIAL · lecture seule → pas de rate limit
 * dédié (bucket global api 120/min suffit). Audit : aucun (lecture).
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse, HttpError } from '@/lib/hpp-errors'

export const dynamic = 'force-dynamic'

const EMAIL_STATUSES = ['PENDING', 'SENT', 'FAILED'] as const
type EmailStatus = (typeof EMAIL_STATUSES)[number]

/** Select METADATA ONLY — jamais body (§7 8G). */
const LOG_SELECT = {
  id: true,
  from: true,
  to: true,
  cc: true,
  subject: true,
  status: true,
  error: true,
  retryCount: true,
  sentAt: true,
  createdAt: true,
  attachments: true,
} as const

export async function GET(req: NextRequest) {
  const g = await withGestion(['ADMIN', 'COMMERCIAL'])
  if (!g.ok) return g.res
  try {
    const sp = new URL(req.url).searchParams
    const statusRaw = sp.get('status')
    if (statusRaw && !EMAIL_STATUSES.includes(statusRaw as EmailStatus)) {
      throw new HttpError(400, 'STATUS_INVALID', 'Statut invalide (PENDING, SENT ou FAILED)')
    }
    const to = sp.get('to')?.trim() || undefined
    const sentBy = sp.get('sentBy')?.trim() || undefined
    const limitRaw = Number(sp.get('limit') ?? 50)
    const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? Math.round(limitRaw) : 50, 1), 100)
    const offsetRaw = Number(sp.get('offset') ?? 0)
    const offset = Math.max(Number.isFinite(offsetRaw) ? Math.round(offsetRaw) : 0, 0)

    const dateFromRaw = sp.get('dateFrom')
    const dateToRaw = sp.get('dateTo')
    let createdAt: { gte?: Date; lte?: Date } | undefined
    if (dateFromRaw || dateToRaw) {
      createdAt = {}
      if (dateFromRaw) {
        const d = new Date(dateFromRaw)
        if (Number.isNaN(d.getTime())) throw new HttpError(400, 'DATE_INVALID', 'dateFrom invalide')
        createdAt.gte = d
      }
      if (dateToRaw) {
        const d = new Date(dateToRaw)
        if (Number.isNaN(d.getTime())) throw new HttpError(400, 'DATE_INVALID', 'dateTo invalide')
        createdAt.lte = d
      }
    }

    const where = {
      ...(statusRaw ? { status: statusRaw } : {}),
      ...(to ? { to: { contains: to } } : {}),
      ...(sentBy ? { sentBy } : {}),
      ...(createdAt ? { createdAt } : {}),
    }

    const [items, total] = await Promise.all([
      db.emailLog.findMany({
        where,
        select: LOG_SELECT,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      db.emailLog.count({ where }),
    ])
    return NextResponse.json({ items, total })
  } catch (e) {
    return errorResponse(e)
  }
}
