'use client'

/**
 * /gestion/more/system — Santé système (Phase 7.5 GAP-ADMIN-5, ADMIN only).
 * DB / disque / uptime / version, intégrations (actives/dormantes), queues,
 * actions admin : forcer cron / backup / purge depuis l'UI.
 */
import { useCallback, useEffect, useState } from 'react'
import {
  Activity, Database, HardDrive, Clock, GitCommitHorizontal, CheckCircle2,
  AlertTriangle, PlayCircle, DownloadCloud, Trash2, Loader2, RefreshCw, Server,
} from 'lucide-react'
import { AppHeader } from '@/components/hpp/app-header'
import { Button } from '@/components/ui/button'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { toast } from 'sonner'

interface Health {
  db: { ok: boolean; latencyMs: number }
  disk: { freeGB: number; totalGB: number }
  uptime: { processSec: number; systemSec: number }
  version: { app: string; commit: string; node: string }
  integrations: { sentry: string; smtp: string; push: string; r2: string }
  queues: { notificationsPending: number; lastCron: { ranAt: string; result: string } | null }
  ranAt: string
}

function uptimeLabel(sec: number): string {
  const days = Math.floor(sec / 86_400)
  const hours = Math.floor((sec % 86_400) / 3_600)
  if (days > 0) return `${days} j ${hours} h`
  return `${hours} h ${Math.floor((sec % 3_600) / 60)} min`
}

export default function GestionSystemPage() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [backupLog, setBackupLog] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const h = await api<Health>('/api/gestion/system/health')
      setHealth(h)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Accès refusé')
      setHealth(null)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function forceCron() {
    setBusy('cron')
    try {
      await api('/api/gestion/system/run-cron', { method: 'POST' })
      toast('Cron quotidien exécuté', { description: 'Devis expirés, rappels factures, purge.' })
      await load()
    } catch (e) {
      toast.error('Cron échoué', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(null)
    }
  }

  async function forceBackup() {
    setBusy('backup')
    try {
      const r = await api<{ ok: boolean; log: string; durationMs: number }>('/api/gestion/system/run-backup', { method: 'POST' })
      setBackupLog(r.log)
      toast.error(r.ok ? 'Backup exécuté' : 'Backup en échec (log ci-dessous)', { description: `${(r.durationMs / 1000).toFixed(1)} s` })
    } catch (e) {
      toast.error('Backup échoué', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(null)
    }
  }

  async function forcePurge() {
    setBusy('purge')
    try {
      await api('/api/gestion/system/run-purge', { method: 'POST' })
      toast('Purge exécutée')
      await load()
    } catch (e) {
      toast.error('Purge échouée', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(null)
    }
  }

  if (error) {
    return (
      <div className="space-y-4">
        <AppHeader title="Système" backHref="/gestion/more" />
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200" data-testid="system-forbidden">
          <Server className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-700">Accès réservé aux ADMIN</p>
          <p className="mt-1 text-xs text-slate-400">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <AppHeader title="Système" backHref="/gestion/more" />

      {health === null && <div className="h-72 animate-pulse rounded-2xl bg-white" />}

      {health && (
        <>
          {/* Santé principale */}
          <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="system-health">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Activity className="h-4 w-4 text-[#0B5FFF]" /> Santé système
              </h2>
              <Button variant="ghost" size="sm" onClick={load} aria-label="Rafraîchir">
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                  <Database className="h-3.5 w-3.5" /> Base de données
                </p>
                <p className={`mt-1 text-sm font-bold ${health.db.ok ? 'text-teal-700' : 'text-rose-600'}`} data-testid="system-db">
                  {health.db.ok ? 'OK' : 'Indisponible'} · {health.db.latencyMs} ms
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                  <HardDrive className="h-3.5 w-3.5" /> Disque
                </p>
                <p className="mt-1 text-sm font-bold text-slate-800">
                  {health.disk.freeGB < 0 ? 'n/d' : `${health.disk.freeGB} Go libres`}
                  {health.disk.totalGB > 0 && <span className="text-xs font-normal text-slate-400"> / {health.disk.totalGB} Go</span>}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                  <Clock className="h-3.5 w-3.5" /> Uptime
                </p>
                <p className="mt-1 text-sm font-bold text-slate-800">{uptimeLabel(health.uptime.processSec)}</p>
                <p className="text-[10px] text-slate-400">machine : {uptimeLabel(health.uptime.systemSec)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                  <GitCommitHorizontal className="h-3.5 w-3.5" /> Version
                </p>
                <p className="mt-1 text-sm font-bold text-slate-800">{health.version.app}</p>
                <p className="text-[10px] text-slate-400">commit {health.version.commit} · node {health.version.node}</p>
              </div>
            </div>
          </section>

          {/* Intégrations */}
          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="system-integrations">
            <h2 className="text-sm font-bold text-slate-900">Intégrations</h2>
            <ul className="mt-2 space-y-2">
              {[
                ['Sentry', health.integrations.sentry, 'Monitoring erreurs'],
                ['SMTP', health.integrations.smtp, 'Emails transactionnels'],
                ['Push VAPID', health.integrations.push, 'Notifications navigateur'],
                ['Cloudflare R2', health.integrations.r2, 'Backups off-site'],
              ].map(([name, status, desc]) => (
                <li key={name} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                  <span>
                    <span className="block text-xs font-semibold text-slate-700">{name}</span>
                    <span className="block text-[10px] text-slate-400">{desc}</span>
                  </span>
                  {status === 'active' ? (
                    <span className="flex items-center gap-1 text-xs font-bold text-teal-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Active
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-xs font-bold text-amber-600">
                      <AlertTriangle className="h-3.5 w-3.5" /> Dormante
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>

          {/* Queues */}
          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="system-queues">
            <h2 className="text-sm font-bold text-slate-900">File d'attente</h2>
            <div className="mt-2 space-y-2">
              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                <span className="text-xs font-semibold text-slate-700">Notifications PENDING (emails)</span>
                <span className={`text-sm font-bold ${health.queues.notificationsPending > 0 ? 'text-amber-600' : 'text-teal-700'}`} data-testid="system-notif-pending">
                  {health.queues.notificationsPending}
                </span>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <span className="block text-xs font-semibold text-slate-700">Dernier cron</span>
                <span className="block text-[11px] text-slate-500" data-testid="system-last-cron">
                  {health.queues.lastCron ? `${fmtDateTime(health.queues.lastCron.ranAt)} UTC` : 'Jamais exécuté'}
                </span>
              </div>
            </div>
          </section>

          {/* Actions admin */}
          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid="system-actions">
            <h2 className="text-sm font-bold text-slate-900">Actions admin</h2>
            <div className="mt-2 grid grid-cols-1 gap-2">
              <Button variant="outline" className="h-12 justify-start rounded-xl" disabled={busy !== null} data-testid="system-run-cron" onClick={forceCron}>
                {busy === 'cron' ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4 text-[#0B5FFF]" />}
                Forcer le cron quotidien
              </Button>
              <Button variant="outline" className="h-12 justify-start rounded-xl" disabled={busy !== null} data-testid="system-run-backup" onClick={forceBackup}>
                {busy === 'backup' ? <Loader2 className="h-4 w-4 animate-spin" /> : <DownloadCloud className="h-4 w-4 text-[#0B5FFF]" />}
                Forcer un backup maintenant
              </Button>
              <Button variant="outline" className="h-12 justify-start rounded-xl" disabled={busy !== null} data-testid="system-run-purge" onClick={forcePurge}>
                {busy === 'purge' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4 text-rose-500" />}
                Forcer la purge des données obsolètes
              </Button>
            </div>
            {backupLog && (
              <pre className="mt-3 max-h-48 overflow-auto rounded-xl bg-slate-900 p-3 text-[10px] leading-relaxed text-teal-200" data-testid="system-backup-log">
                {backupLog}
              </pre>
            )}
          </section>
        </>
      )}
    </div>
  )
}
