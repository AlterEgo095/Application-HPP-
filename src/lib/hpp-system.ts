/**
 * Phase 7.5 GAP-ADMIN-5 — Santé système (ADMIN).
 * État DB (latence), disque, uptime, version/commit, intégrations (Sentry,
 * SMTP, Push VAPID, R2 — statique : actives / dormantes selon env), queues
 * (notifications PENDING, dernier cron), actions admin (cron / purge / backup).
 */
import { execFile } from 'child_process'
import os from 'os'
import { statfsSync } from 'fs'
import path from 'path'
import { db } from '@/lib/db'
import { writeAuditLog } from '@/lib/hpp-audit'
import { purgeStaleData } from '@/lib/hpp-purge'
import { expireDueQuotes } from '@/lib/hpp-quote-service'
import { notifyOverdueInvoices } from '@/lib/hpp-invoice-service'
import { notifyOverdueFollowUps } from '@/lib/hpp-followup'

export interface SystemHealth {
  db: { ok: boolean; latencyMs: number }
  disk: { freeGB: number; totalGB: number }
  uptime: { processSec: number; systemSec: number }
  version: { app: string; commit: string; node: string }
  integrations: {
    sentry: 'active' | 'dormant'
    smtp: 'active' | 'dormant'
    push: 'active' | 'dormant'
    r2: 'active' | 'dormant'
  }
  queues: {
    notificationsPending: number
    lastCron: { ranAt: string; result: string } | null
  }
  ranAt: string
}

export async function getSystemHealth(): Promise<SystemHealth> {
  // DB : ping + latence
  const t0 = Date.now()
  let dbOk = true
  try {
    await db.$queryRawUnsafe('SELECT 1')
  } catch {
    dbOk = false
  }
  const latencyMs = Date.now() - t0

  // Disque (data dir)
  let freeGB = -1
  let totalGB = -1
  try {
    const s = statfsSync(process.env.HPP_DATA_DIR ?? process.cwd())
    freeGB = Number(((s.bavail * s.bsize) / 1024 ** 3).toFixed(1))
    totalGB = Number(((s.blocks * s.bsize) / 1024 ** 3).toFixed(1))
  } catch {
    // indisponible (sandbox) → -1
  }

  // Intégrations : statique selon variables d'environnement
  const integrations = {
    sentry: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN ? ('active' as const) : ('dormant' as const),
    smtp: process.env.SMTP_HOST && process.env.SMTP_PASS ? ('active' as const) : ('dormant' as const),
    push: process.env.HPP_VAPID_PUBLIC && process.env.HPP_VAPID_PRIVATE ? ('active' as const) : ('dormant' as const),
    r2: process.env.R2_ACCESS_KEY && process.env.R2_SECRET_KEY ? ('active' as const) : ('dormant' as const),
  }

  // Queues
  const [notificationsPending, lastCronLog] = await Promise.all([
    db.notification.count({ where: { deliveryStatus: 'PENDING' } }),
    db.auditLog.findFirst({
      where: { action: { startsWith: 'CRON' } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, meta: true },
    }),
  ])

  return {
    db: { ok: dbOk, latencyMs },
    disk: { freeGB, totalGB },
    uptime: { processSec: Math.round(process.uptime()), systemSec: Math.round(os.uptime()) },
    version: {
      app: process.env.HPP_APP_VERSION ?? '7.5.0',
      commit: process.env.HPP_COMMIT ?? 'unknown',
      node: process.version,
    },
    integrations,
    queues: {
      notificationsPending,
      lastCron: lastCronLog
        ? { ranAt: lastCronLog.createdAt.toISOString(), result: (lastCronLog.meta ?? '').slice(0, 300) }
        : null,
    },
    ranAt: new Date().toISOString(),
  }
}

/** Cron quotidien forcé (ADMIN) — mêmes fonctions que /api/cron/daily. */
export async function runDailyCron(actor: { sub: string; role: string }) {
  const quotes = await expireDueQuotes()
  const overdue = await notifyOverdueInvoices()
  const followUps = await notifyOverdueFollowUps()
  const purged = await purgeStaleData()
  const result = { expired: quotes.expired, expiringSoon: quotes.expiringSoon, overdue, followUpsOverdue: followUps, purged }
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'CRON_DAILY',
    entity: 'System',
    meta: result,
  })
  return result
}

/** Purge manuelle (ADMIN) — purgeStaleData + audit. */
export async function runPurge(actor: { sub: string; role: string }) {
  const purged = await purgeStaleData()
  await writeAuditLog({ actorId: actor.sub, actorRole: actor.role, action: 'PURGE_MANUAL', entity: 'System', meta: purged })
  return purged
}

export interface BackupResult {
  ok: boolean
  log: string
  durationMs: number
}

/**
 * Backup forcé (ADMIN) — exécute deploy-vps/backup.sh (child_process, timeout 120 s).
 * Retourne le log (tronqué) ; échec non bloquant (log renvoyé pour diagnostic).
 */
export function runBackup(): Promise<BackupResult> {
  const script = path.join(process.cwd(), 'deploy-vps', 'backup.sh')
  const t0 = Date.now()
  return new Promise((resolve) => {
    execFile(
      'bash',
      [script],
      { timeout: 120_000, env: { ...process.env, HPP_BACKUP_MANUAL: '1' } },
      (err, stdout, stderr) => {
        const log = `${stdout ?? ''}${stderr ? `\n[stderr]\n${stderr}` : ''}`.trim()
        resolve({
          ok: !err,
          log: log.slice(-4000) || (err ? `échec : ${err.message}` : 'aucune sortie'),
          durationMs: Date.now() - t0,
        })
      },
    )
  })
}
