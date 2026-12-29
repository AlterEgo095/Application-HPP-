/**
 * Cron quotidien (D-P3-5) — protégé par CRON_SECRET (Bearer).
 * Actions : expiration des devis SENT échus (→ EXPIRED + notification staff),
 * devis expirant sous 3 jours (QUOTE_EXPIRING), factures ISSUED en retard (INVOICE_OVERDUE).
 * VPS : crontab `0 8 * * * curl -X POST https://hpph.net/api/cron/daily -H "Authorization: Bearer $CRON_SECRET"`
 */
import { NextRequest, NextResponse } from 'next/server'
import { errorResponse } from '@/lib/hpp-errors'
import { expireDueQuotes } from '@/lib/hpp-quote-service'
import { notifyOverdueInvoices } from '@/lib/hpp-invoice-service'
import { notifyOverdueFollowUps } from '@/lib/hpp-followup'
import { purgeStaleData } from '@/lib/hpp-purge'
import { autoArchiveClosedGroups } from '@/lib/hpp-containers'
import { retryPendingEmails } from '@/lib/hpp-mailer'
import { purgeExpiredConsents } from '@/lib/hpp-consent'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') ?? ''
  const expected = process.env.CRON_SECRET ?? ''
  if (!expected || expected.length < 24) {
    return NextResponse.json({ error: 'CRON_SECRET_MISSING', message: 'CRON_SECRET non configurée sur le serveur' }, { status: 500 })
  }
  if (auth !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'UNAUTHORIZED', message: 'Secret cron invalide' }, { status: 401 })
  }
  try {
    const quotes = await expireDueQuotes()
    const overdue = await notifyOverdueInvoices()
    const followUps = await notifyOverdueFollowUps()
    const purge = await purgeStaleData()
    // Phase 8B (D-P8B-5) : auto-archive 7j des groupages CLOSED — non-bloquant
    // (échec = log, la réponse cron reste ok:true — INC-12 préservé)
    let groupAutoArchived = 0
    try {
      const archived = await autoArchiveClosedGroups()
      groupAutoArchived = archived.archived
    } catch (e) {
      console.error('[cron] auto-archive groupages ignoré', e)
    }
    // Phase 8G (D-P8G-6=A) : retry emails PENDING (batch 20, < 24 h, max 3)
    // — non-bloquant, échec = log, la réponse cron reste ok:true (INC-12)
    let emailsPending = 0
    let emailRetry: Awaited<ReturnType<typeof retryPendingEmails>> = { retried: 0, sent: 0, failed: 0, markedFailed: 0, emailsPending: 0, dormant: false }
    try {
      emailRetry = await retryPendingEmails()
      emailsPending = emailRetry.emailsPending
    } catch (e) {
      console.error('[cron] retry emails ignoré', e)
    }
    // Phase 8D-1 (D-P8D-1=A) : filet purge consentements révoqués non purgés
    // — non-bloquant, échec = log, la réponse cron reste ok:true (INC-12)
    let consentsPurged = 0
    try {
      consentsPurged = await purgeExpiredConsents()
    } catch (e) {
      console.error('[cron] purge consentements ignorée', e)
    }
    return NextResponse.json({
      ok: true,
      expired: quotes.expired,
      expiringSoon: quotes.expiringSoon,
      overdue,
      followUpsOverdue: followUps,
      purged: purge,
      groupAutoArchived,
      emailsPending,
      emailRetry,
      consentsPurged,
      ranAt: new Date().toISOString(),
    })
  } catch (e) {
    return errorResponse(e)
  }
}
