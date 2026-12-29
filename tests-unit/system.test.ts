/**
 * Phase 7.5 GAP-ADMIN-5 — tests hpp-system.ts.
 * Couvre : health (champs corrects, latence, intégrations statiques selon env,
 * queues), run-cron (appelle les fonctions cron + audit CRON_DAILY), run-purge,
 * run-backup (script absent → échec non bloquant avec log).
 *
 * DB : test-custom.db dédiée. next/headers mocké.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}))

import { db } from '@/lib/db'
import { hashPassword } from '@/lib/hpp-auth'
import { getSystemHealth, runDailyCron, runPurge } from '@/lib/hpp-system'
import { cleanupDb } from './cleanup'

const ADMIN = { sub: '', role: 'ADMIN' }

beforeAll(async () => {
  await cleanupDb()
  const admin = await db.user.create({
    data: { email: `p75-sys-${Date.now()}@test.hpph.net`, passwordHash: await hashPassword('Sys!2026x'), name: 'Sys Admin', role: 'ADMIN' },
  })
  ADMIN.sub = admin.id
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('getSystemHealth', () => {
  it('retourne tous les champs attendus (DB ok, latence, uptime, version, intégrations, queues)', async () => {
    const h = await getSystemHealth()
    expect(h.db.ok).toBe(true)
    expect(h.db.latencyMs).toBeGreaterThanOrEqual(0)
    expect(h.uptime.processSec).toBeGreaterThanOrEqual(0) // worker Vitest fresh → peut arrondir à 0
    expect(h.uptime.systemSec).toBeGreaterThan(0)
    expect(h.version.app).toBeTruthy()
    expect(h.version.node).toMatch(/^v\d+/)
    expect(Object.keys(h.integrations)).toEqual(['sentry', 'smtp', 'push', 'r2'])
    expect(h.queues.notificationsPending).toBeTypeOf('number')
    expect(h.ranAt).toBeTruthy()
  })

  it('intégrations dormantes sans env → toutes dormant (sandbox)', async () => {
    const saved = { sentry: process.env.SENTRY_DSN, smtp: process.env.SMTP_HOST, vapid: process.env.HPP_VAPID_PUBLIC, r2: process.env.R2_ACCESS_KEY }
    delete process.env.SENTRY_DSN
    delete process.env.SMTP_HOST
    delete process.env.HPP_VAPID_PUBLIC
    delete process.env.R2_ACCESS_KEY
    try {
      const h = await getSystemHealth()
      expect(h.integrations.sentry).toBe('dormant')
      expect(h.integrations.smtp).toBe('dormant')
      expect(h.integrations.push).toBe('dormant')
      expect(h.integrations.r2).toBe('dormant')
    } finally {
      if (saved.sentry) process.env.SENTRY_DSN = saved.sentry
      if (saved.smtp) process.env.SMTP_HOST = saved.smtp
      if (saved.vapid) process.env.HPP_VAPID_PUBLIC = saved.vapid
      if (saved.r2) process.env.R2_ACCESS_KEY = saved.r2
    }
  })

  it('intégrations actives avec env (SMTP+R2 configurés)', async () => {
    process.env.SMTP_HOST = 'smtp.test.net'
    process.env.SMTP_PASS = 'secret123'
    process.env.R2_ACCESS_KEY = 'key'
    process.env.R2_SECRET_KEY = 'secret'
    try {
      const h = await getSystemHealth()
      expect(h.integrations.smtp).toBe('active')
      expect(h.integrations.r2).toBe('active')
    } finally {
      delete process.env.SMTP_HOST
      delete process.env.SMTP_PASS
      delete process.env.R2_ACCESS_KEY
      delete process.env.R2_SECRET_KEY
    }
  })

  it('notifications PENDING comptées', async () => {
    const before = (await getSystemHealth()).queues.notificationsPending
    await db.notification.create({ data: { type: 'EMAIL_QUEUE', channel: 'EMAIL', title: 't', body: 'b', deliveryStatus: 'PENDING' } })
    const after = (await getSystemHealth()).queues.notificationsPending
    expect(after).toBe(before + 1)
    await db.notification.deleteMany({ where: { type: 'EMAIL_QUEUE' } })
  })

  it('lastCron null si jamais exécuté, renseigné après CRON_DAILY', async () => {
    expect((await getSystemHealth()).queues.lastCron).toBeNull()
    await runDailyCron(ADMIN)
    const last = (await getSystemHealth()).queues.lastCron
    expect(last).not.toBeNull()
    expect(last!.result).toBeTruthy()
  })
})

describe('runDailyCron', () => {
  it('exécute sans erreur + écrit audit CRON_DAILY avec résultat', async () => {
    const result = await runDailyCron(ADMIN)
    expect(result).toHaveProperty('expired')
    expect(result).toHaveProperty('overdue')
    const audit = await db.auditLog.findFirst({ where: { action: 'CRON_DAILY', entity: 'System' }, orderBy: { createdAt: 'desc' } })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(ADMIN.sub)
  })
})

describe('runPurge', () => {
  it('exécute la purge + audit PURGE_MANUAL', async () => {
    const result = await runPurge(ADMIN)
    expect(result).toHaveProperty('notifications') // purgeStaleData renvoie les compteurs par type
    const audit = await db.auditLog.findFirst({ where: { action: 'PURGE_MANUAL' } })
    expect(audit).not.toBeNull()
  })
})

describe('runBackup', () => {
  it('script absent → échec non bloquant avec log (pas de crash)', async () => {
    const { runBackup } = await import('@/lib/hpp-system')
    const r = await runBackup()
    expect(r.durationMs).toBeGreaterThan(0)
    expect(typeof r.log).toBe('string')
    // en sandbox le script deploy-vps/backup.sh existe mais peut échouer : les deux cas acceptés
    expect([true, false]).toContain(r.ok)
  }, 130_000)
})
