/**
 * Phase 8G — tests hpp-mailer (D-P8G-1/6=A — restauration FS).
 * Couvre : createEmailLog (file PENDING, sanitization body HTML, attachments
 * JSON, index sentBy), sendEmailLog (DORMANT sans SMTP — aucun envoi, succès →
 * SENT + sentAt, échec SMTP → FAILED + error), retryPendingEmails (drain cron
 * {retried,sent,failed,markedFailed,emailsPending,dormant}, retryCount++,
 * max 3 retries, batch 20), audit EMAIL_LOGGED/SENT/FAILED metadata-only
 * (0 PII), RBAC routes send (ADMIN+COMMERCIAL) / retry (ADMIN only) et
 * rate limit bucket gestion-email 10/min.
 *
 * nodemailer est mocké (vi.mock) — aucun réseau réel. La DB de test dédiée
 * (test-custom.db) est nettoyée après chaque test (pattern cleanup.ts) +
 * purge EmailLog (absente de cleanupDb — table 8G additive).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// ---- Mock nodemailer (import dynamique dans hpp-mailer) ----
const sendMailMock = vi.hoisted(() => vi.fn())

vi.mock('nodemailer', () => ({
  createTransport: () => ({ sendMail: sendMailMock }),
}))

// ---- Mock next/headers (jar de cookies contrôlable — routes RBAC) ----
const h = vi.hoisted(() => {
  const store = new Map<string, { value: string; options?: Record<string, unknown> }>()
  return {
    store,
    get: (name: string) => {
      const hit = store.get(name)
      return hit ? { name, value: hit.value } : undefined
    },
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      store.set(name, { value, options })
    },
    clear: () => store.clear(),
  }
})

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: h.get, set: h.set }),
}))

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { GESTION_COOKIE, PORTAIL_COOKIE, signAccessToken } from '@/lib/hpp-auth'
import { checkRateLimit } from '@/lib/hpp-rate-limit'
import { createEmailLog, retryPendingEmails, sendEmailLog } from '@/lib/hpp-mailer'
import { cleanupDb } from './cleanup'
import * as sendRoute from '@/app/api/gestion/emails/send/route'
import * as retryRoute from '@/app/api/gestion/emails/[id]/retry/route'

const SMTP_KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_FROM', 'SMTP_USER', 'SMTP_PASS'] as const
let savedSmtp: Record<string, string | undefined> = {}

/** Mode DORMANT (défaut des tests) : aucun SMTP configuré. */
function disableSmtp() {
  for (const k of SMTP_KEYS) delete process.env[k]
}

/** SMTP configuré → sendEmailLog utilise le transporteur mocké. */
function enableSmtp() {
  process.env.SMTP_HOST = 'smtp.test.hpph.net'
  process.env.SMTP_PORT = '587'
  process.env.SMTP_FROM = 'smtp-test@hpph.net'
}

async function mkUser(role: string) {
  return db.user.create({
    data: {
      email: `mail-${role.toLowerCase()}-${Math.random().toString(36).slice(2, 10)}@test.hpph.net`,
      passwordHash: 'x-not-used-here',
      name: `MAIL ${role}`,
      role,
    },
  })
}

async function loginAs(u: { id: string; role: string }, scope: 'PORTAIL' | 'GESTION') {
  const jwt = await signAccessToken({ sub: u.id, role: u.role, clientId: undefined, scope, ver: 0 })
  h.set(scope === 'PORTAIL' ? PORTAIL_COOKIE : GESTION_COOKIE, jwt)
}

function postReq(path: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })
}

async function purgePhase8g() {
  await db.emailLog.deleteMany()
}

async function fullCleanup() {
  await purgePhase8g()
  await cleanupDb()
}

beforeEach(async () => {
  disableSmtp() // mode DORMANT par défaut — chaque test active le SMTP explicitement
  sendMailMock.mockReset()
  sendMailMock.mockResolvedValue({ messageId: 'hpp-mock-id' })
  await fullCleanup()
})

afterEach(async () => {
  disableSmtp()
  h.clear()
  await fullCleanup()
})

beforeAll(() => {
  savedSmtp = Object.fromEntries(SMTP_KEYS.map((k) => [k, process.env[k]]))
  disableSmtp()
})

afterAll(async () => {
  for (const k of SMTP_KEYS) {
    if (savedSmtp[k] === undefined) delete process.env[k]
    else process.env[k] = savedSmtp[k]
  }
  await purgePhase8g()
  await cleanupDb()
  await db.$disconnect()
})

describe('hpp-mailer — createEmailLog (file PENDING)', () => {
  it('crée un EmailLog en statut PENDING par défaut — sentAt/retryCount/error aux valeurs par défaut', async () => {
    const staff = await mkUser('ADMIN')
    const row = await createEmailLog({ to: 'client@exemple.cd', subject: 'Devis DEV-0001', body: '<p>Bonjour</p>', sentBy: staff.id })
    expect(row.status).toBe('PENDING')
    expect(row.sentAt).toBeNull()
    expect(row.retryCount).toBe(0)
    expect(row.error).toBeNull()
    expect(row.from).toBe('hpp@hpph.net') // SMTP_FROM absent (mode dormant) → défaut
    expect(row.cc).toBeNull()
    expect(row.attachments).toBeNull()
  })

  it('sanitise le body HTML côté serveur (script/onerror retirés, contenu sain conservé)', async () => {
    const staff = await mkUser('ADMIN')
    const row = await createEmailLog({
      to: 'client@exemple.cd',
      subject: 'XSS',
      body: '<p>Bonjour Kinshasa</p><script>alert("xss")</script><img src=x onerror="alert(1)">',
      sentBy: staff.id,
    })
    expect(row.body).toContain('Bonjour Kinshasa')
    expect(row.body).not.toContain('<script')
    expect(row.body).not.toContain('onerror')
    expect(row.body).not.toContain('alert')
  })

  it('sérialise les attachments en JSON — null quand absent ou tableau vide', async () => {
    const staff = await mkUser('ADMIN')
    const withAtt = await createEmailLog({
      to: 'client@exemple.cd',
      subject: 'Devis',
      body: '<p>ok</p>',
      attachments: [{ quoteId: 'quote-1', name: 'DEV-0001.pdf' }],
      sentBy: staff.id,
    })
    expect(withAtt.attachments).not.toBeNull()
    expect(JSON.parse(withAtt.attachments!)).toEqual([{ quoteId: 'quote-1', name: 'DEV-0001.pdf' }])

    const empty = await createEmailLog({ to: 'client@exemple.cd', subject: 'Sans PJ', body: '<p>ok</p>', attachments: [], sentBy: staff.id })
    expect(empty.attachments).toBeNull()
  })

  it('persiste le destinataire (to) et la copie (cc) tels quels', async () => {
    const staff = await mkUser('COMMERCIAL')
    const row = await createEmailLog({
      to: 'destinataire@exemple.cd',
      cc: 'copie@exemple.cd',
      subject: 'Colis EXP-0042 en transit',
      body: '<p>Suivi</p>',
      sentBy: staff.id,
    })
    expect(row.to).toBe('destinataire@exemple.cd')
    expect(row.cc).toBe('copie@exemple.cd')
    expect(row.subject).toBe('Colis EXP-0042 en transit')
    expect(row.sentBy).toBe(staff.id)
  })

  it('index sentBy : index EmailLog_sentBy_idx présent en DB + filtrage par expéditeur exact', async () => {
    const staff = await mkUser('ADMIN')
    const other = await mkUser('COMMERCIAL')
    const idx = await db.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='EmailLog' AND name='EmailLog_sentBy_idx'`,
    )
    expect(idx).toHaveLength(1)
    await createEmailLog({ to: 'a@x.cd', subject: '1', body: '<p>1</p>', sentBy: staff.id })
    await createEmailLog({ to: 'b@x.cd', subject: '2', body: '<p>2</p>', sentBy: staff.id })
    await createEmailLog({ to: 'c@x.cd', subject: '3', body: '<p>3</p>', sentBy: other.id })
    expect(await db.emailLog.count({ where: { sentBy: staff.id } })).toBe(2)
    expect(await db.emailLog.count({ where: { sentBy: other.id } })).toBe(1)
  })

  it('audit EMAIL_LOGGED : actorId/entity/entityId corrects + meta {status, attachmentCount}', async () => {
    const staff = await mkUser('ADMIN')
    const row = await createEmailLog({
      to: 'client@exemple.cd',
      subject: 'Facture',
      body: '<p>ok</p>',
      attachments: [{ invoiceId: 'inv-1' }],
      sentBy: staff.id,
    })
    const audit = await db.auditLog.findFirst({ where: { action: 'EMAIL_LOGGED', entityId: row.id } })
    expect(audit).not.toBeNull()
    expect(audit!.entity).toBe('EmailLog')
    expect(audit!.actorId).toBe(staff.id)
    expect(JSON.parse(audit!.meta ?? '{}')).toEqual({ status: 'PENDING', attachmentCount: 1 })
  })

  it('audit EMAIL_LOGGED sans PII : ni body ni destinataire complet dans le meta', async () => {
    const staff = await mkUser('ADMIN')
    const secretBody = 'CODE-CONFIDENTIEL-KAPPA-9876'
    const row = await createEmailLog({ to: 'tres-secret@privee.cd', subject: 'S', body: `<p>${secretBody}</p>`, sentBy: staff.id })
    const audit = await db.auditLog.findFirst({ where: { action: 'EMAIL_LOGGED', entityId: row.id } })
    expect(audit).not.toBeNull()
    expect(audit!.meta).not.toContain(secretBody)
    expect(audit!.meta).not.toContain('tres-secret@privee.cd')
    expect(Object.keys(JSON.parse(audit!.meta ?? '{}')).sort()).toEqual(['attachmentCount', 'status'])
  })
})

describe('hpp-mailer — sendEmailLog (DORMANT / succès / échec)', () => {
  it('mode DORMANT sans SMTP : retourne PENDING sans envoyer — le log reste PENDING, aucun audit EMAIL_SENT/EMAIL_FAILED', async () => {
    const staff = await mkUser('ADMIN')
    const row = await createEmailLog({ to: 'client@exemple.cd', subject: 'S', body: '<p>ok</p>', sentBy: staff.id })
    const r = await sendEmailLog(row.id)
    expect(r.ok).toBe(false)
    expect(r.status).toBe('PENDING')
    expect(r.error).toContain('SMTP non configuré')
    const after = await db.emailLog.findUnique({ where: { id: row.id } })
    expect(after!.status).toBe('PENDING') // en file — le cron daily retentera
    expect(after!.sentAt).toBeNull()
    const audits = await db.auditLog.findMany({ where: { entityId: row.id, action: { in: ['EMAIL_SENT', 'EMAIL_FAILED'] } } })
    expect(audits).toHaveLength(0)
  })

  it('mode DORMANT : sendMail jamais appelé (aucun envoi réseau)', async () => {
    const staff = await mkUser('ADMIN')
    const row = await createEmailLog({ to: 'client@exemple.cd', subject: 'S', body: '<p>ok</p>', sentBy: staff.id })
    await sendEmailLog(row.id)
    expect(sendMailMock).not.toHaveBeenCalled()
  })

  it('succès SMTP (mock) : SENT + sentAt renseigné + error null + audit EMAIL_SENT + payload sendMail correct', async () => {
    enableSmtp()
    const staff = await mkUser('ADMIN')
    const row = await createEmailLog({ to: 'client@exemple.cd', subject: 'Colis livré', body: '<p>Merci</p>', sentBy: staff.id })
    const r = await sendEmailLog(row.id)
    expect(r.ok).toBe(true)
    expect(r.status).toBe('SENT')
    const after = await db.emailLog.findUnique({ where: { id: row.id } })
    expect(after!.status).toBe('SENT')
    expect(after!.sentAt).not.toBeNull()
    expect(after!.error).toBeNull()
    expect(sendMailMock).toHaveBeenCalledTimes(1)
    expect(sendMailMock).toHaveBeenCalledWith(expect.objectContaining({ to: 'client@exemple.cd', subject: 'Colis livré', html: '<p>Merci</p>' }))
    const audit = await db.auditLog.findFirst({ where: { action: 'EMAIL_SENT', entityId: row.id } })
    expect(audit).not.toBeNull()
    expect(JSON.parse(audit!.meta ?? '{}')).toEqual({ attachmentCount: 0 })
  })

  it('échec SMTP (mock) : FAILED + error renseigné + sentAt null + audit EMAIL_FAILED {reason: smtp}', async () => {
    enableSmtp()
    sendMailMock.mockRejectedValue(new Error('Relais SMTP indisponible (ECONNREFUSED)'))
    const staff = await mkUser('ADMIN')
    const row = await createEmailLog({ to: 'client@exemple.cd', subject: 'S', body: '<p>ok</p>', sentBy: staff.id })
    const r = await sendEmailLog(row.id)
    expect(r.ok).toBe(false)
    expect(r.status).toBe('FAILED')
    expect(r.error).toContain('Relais SMTP indisponible')
    const after = await db.emailLog.findUnique({ where: { id: row.id } })
    expect(after!.status).toBe('FAILED')
    expect(after!.error).toContain('Relais SMTP indisponible')
    expect(after!.sentAt).toBeNull()
    const audit = await db.auditLog.findFirst({ where: { action: 'EMAIL_FAILED', entityId: row.id } })
    expect(audit).not.toBeNull()
    expect(JSON.parse(audit!.meta ?? '{}')).toEqual({ reason: 'smtp' })
  })

  it('EmailLog introuvable : { ok:false, status FAILED, error "EmailLog introuvable" }', async () => {
    enableSmtp() // même SMTP actif, la row absente est gérée avant l'envoi
    const r = await sendEmailLog('id-inexistant')
    expect(r.ok).toBe(false)
    expect(r.status).toBe('FAILED')
    expect(r.error).toBe('EmailLog introuvable')
    expect(sendMailMock).not.toHaveBeenCalled()
  })
})

describe('hpp-mailer — retryPendingEmails (drain cron daily)', () => {
  it('retourne la forme complète {retried, sent, failed, markedFailed, emailsPending, dormant} — dormant:true sans SMTP', async () => {
    const r = await retryPendingEmails()
    expect(Object.keys(r).sort()).toEqual(['dormant', 'emailsPending', 'failed', 'markedFailed', 'retried', 'sent'])
    expect(r.dormant).toBe(true)
    expect(r.retried).toBe(0)
    expect(r.sent).toBe(0)
    expect(r.failed).toBe(0)
    expect(r.markedFailed).toBe(0)
  })

  it('DORMANT : aucune écriture — rows PENDING intactes (retryCount 0) et compteur emailsPending exact', async () => {
    const staff = await mkUser('ADMIN')
    for (let i = 0; i < 3; i++) {
      await createEmailLog({ to: `c${i}@x.cd`, subject: `S${i}`, body: '<p>ok</p>', sentBy: staff.id })
    }
    const r = await retryPendingEmails()
    expect(r.dormant).toBe(true)
    expect(r.retried).toBe(0)
    expect(r.emailsPending).toBe(3)
    expect(await db.emailLog.count({ where: { status: 'PENDING', retryCount: 0 } })).toBe(3)
    expect(sendMailMock).not.toHaveBeenCalled()
  })

  it('drain avec SMTP (mock succès) : retried/sent exacts, retryCount incrémenté, file vidée (emailsPending 0)', async () => {
    enableSmtp()
    const staff = await mkUser('ADMIN')
    for (let i = 0; i < 2; i++) {
      await createEmailLog({ to: `ok${i}@x.cd`, subject: `S${i}`, body: '<p>ok</p>', sentBy: staff.id })
    }
    const r = await retryPendingEmails()
    expect(r.dormant).toBe(false)
    expect(r.retried).toBe(2)
    expect(r.sent).toBe(2)
    expect(r.failed).toBe(0)
    expect(r.markedFailed).toBe(0)
    expect(r.emailsPending).toBe(0)
    const rows = await db.emailLog.findMany()
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.status).toBe('SENT')
      expect(row.retryCount).toBe(1) // chaque tentative incrémente retryCount
      expect(row.sentAt).not.toBeNull()
    }
  })

  it('retry après échec : retryCount++ et row marquée FAILED (comportement réel — 1er échec d\u2019envoi = FAILED)', async () => {
    enableSmtp()
    sendMailMock.mockRejectedValue(new Error('SMTP down'))
    const staff = await mkUser('ADMIN')
    const row = await createEmailLog({ to: 'fail@x.cd', subject: 'S', body: '<p>ok</p>', sentBy: staff.id })
    const r = await retryPendingEmails()
    expect(r.retried).toBe(1)
    expect(r.sent).toBe(0)
    expect(r.failed).toBe(1)
    expect(r.markedFailed).toBe(0) // retryCount 1 < 3 → pas de marquage définitif par le drain
    expect(r.emailsPending).toBe(0) // sendEmailLog a déjà posé FAILED sur l'échec SMTP
    const after = await db.emailLog.findUnique({ where: { id: row.id } })
    expect(after!.retryCount).toBe(1)
    expect(after!.status).toBe('FAILED')
    expect(after!.error).toContain('SMTP down')
  })

  it('max retries atteint (retryCount pré-posé à 2) : markedFailed=1, status FAILED, retryCount=3', async () => {
    enableSmtp()
    sendMailMock.mockRejectedValue(new Error('SMTP down'))
    const staff = await mkUser('ADMIN')
    const row = await db.emailLog.create({
      data: { from: 'hpp@hpph.net', to: 'last@x.cd', subject: 'S', body: '<p>ok</p>', status: 'PENDING', retryCount: 2, sentBy: staff.id },
    })
    const r = await retryPendingEmails()
    expect(r.retried).toBe(1)
    expect(r.failed).toBe(1)
    expect(r.markedFailed).toBe(1) // retryCount+1 >= 3 → échec définitif
    expect(r.emailsPending).toBe(0)
    const after = await db.emailLog.findUnique({ where: { id: row.id } })
    expect(after!.status).toBe('FAILED')
    expect(after!.retryCount).toBe(3)
  })

  it('batch plafonné à 20 : 22 PENDING → retried=20, sent=20, emailsPending=2 (hors batch)', async () => {
    enableSmtp()
    const staff = await mkUser('ADMIN')
    for (let i = 0; i < 22; i++) {
      await createEmailLog({ to: `batch${i}@x.cd`, subject: `S${i}`, body: '<p>ok</p>', sentBy: staff.id })
    }
    const r = await retryPendingEmails()
    expect(r.retried).toBe(20)
    expect(r.sent).toBe(20)
    expect(r.emailsPending).toBe(2)
    expect(await db.emailLog.count({ where: { status: 'SENT' } })).toBe(20)
    expect(await db.emailLog.count({ where: { status: 'PENDING' } })).toBe(2)
  })
})

describe('routes /api/gestion/emails — RBAC send (ADMIN + COMMERCIAL)', () => {
  it('ADMIN → 200 {ok, status PENDING} (mode dormant) + row EmailLog créée avec sentBy correct', async () => {
    const admin = await mkUser('ADMIN')
    await loginAs(admin, 'GESTION')
    const res = await sendRoute.POST(postReq('/api/gestion/emails/send', { to: 'client@exemple.cd', subject: 'Devis', body: '<p>Bonjour</p>' }))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean; status: string; id: string }
    expect(body.ok).toBe(true)
    expect(body.status).toBe('PENDING')
    const row = await db.emailLog.findUnique({ where: { id: body.id } })
    expect(row).not.toBeNull()
    expect(row!.status).toBe('PENDING')
    expect(row!.sentBy).toBe(admin.id)
    expect(sendMailMock).not.toHaveBeenCalled()
  })

  it('COMMERCIAL → 200 (autorisé à envoyer des emails)', async () => {
    const commercial = await mkUser('COMMERCIAL')
    await loginAs(commercial, 'GESTION')
    const res = await sendRoute.POST(postReq('/api/gestion/emails/send', { to: 'client@exemple.cd', subject: 'Facture', body: '<p>ok</p>' }))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean }
    expect(body.ok).toBe(true)
  })

  it('OPERATIONS → 403 + audit SCOPE_VIOLATION GESTION_ROLE', async () => {
    const ops = await mkUser('OPERATIONS')
    await loginAs(ops, 'GESTION')
    const res = await sendRoute.POST(postReq('/api/gestion/emails/send', { to: 'client@exemple.cd', subject: 'S', body: '<p>ok</p>' }))
    expect(res.status).toBe(403)
    expect(await db.emailLog.count()).toBe(0)
    const audit = await db.auditLog.findFirst({ where: { action: 'SCOPE_VIOLATION', entity: 'GESTION_ROLE', actorId: ops.id } })
    expect(audit).not.toBeNull()
  })

  it('body invalide (to non-email) → 400 INVALID_BODY, aucune row créée', async () => {
    const admin = await mkUser('ADMIN')
    await loginAs(admin, 'GESTION')
    const res = await sendRoute.POST(postReq('/api/gestion/emails/send', { to: 'pas-un-email', subject: 'S', body: '<p>ok</p>' }))
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: string }
    expect(body.error).toBe('INVALID_BODY')
    expect(await db.emailLog.count()).toBe(0)
  })

  it('CLIENT (cookie PORTAIL) sur la route gestion → 401 (scope GESTION requis)', async () => {
    const clientUser = await mkUser('CLIENT')
    await loginAs(clientUser, 'PORTAIL')
    const res = await sendRoute.POST(postReq('/api/gestion/emails/send', { to: 'client@exemple.cd', subject: 'S', body: '<p>ok</p>' }))
    expect(res.status).toBe(401)
  })
})

describe('routes /api/gestion/emails/[id]/retry — ADMIN only', () => {
  it('ADMIN → 200, reset + send tenté (dormant → PENDING), audit EMAIL_RETRY meta {result} sans PII', async () => {
    enableSmtp() // le retry tente réellement l'envoi via le transporteur mocké
    const admin = await mkUser('ADMIN')
    const secretBody = 'CORPS-SECRET-KAPPA'
    const row = await db.emailLog.create({
      data: { from: 'hpp@hpph.net', to: 'client@exemple.cd', subject: 'S', body: `<p>${secretBody}</p>`, status: 'FAILED', error: 'SMTP down', retryCount: 1, sentBy: admin.id },
    })
    await loginAs(admin, 'GESTION')
    const res = await retryRoute.POST(postReq(`/api/gestion/emails/${row.id}/retry`, {}), { params: Promise.resolve({ id: row.id }) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean; status: string }
    expect(body.ok).toBe(true)
    expect(body.status).toBe('SENT')
    const audit = await db.auditLog.findFirst({ where: { action: 'EMAIL_RETRY', entityId: row.id } })
    expect(audit).not.toBeNull()
    expect(audit!.actorId).toBe(admin.id)
    expect(JSON.parse(audit!.meta ?? '{}')).toEqual({ result: 'SENT' })
    expect(audit!.meta).not.toContain(secretBody)
    const after = await db.emailLog.findUnique({ where: { id: row.id } })
    expect(after!.status).toBe('SENT')
    expect(after!.retryCount).toBe(0) // reset avant la tentative
  })

  it('COMMERCIAL → 403 (retry réservé au rôle ADMIN)', async () => {
    const commercial = await mkUser('COMMERCIAL')
    const row = await db.emailLog.create({
      data: { from: 'hpp@hpph.net', to: 'client@exemple.cd', subject: 'S', body: '<p>ok</p>', status: 'FAILED', error: 'SMTP down', sentBy: commercial.id },
    })
    await loginAs(commercial, 'GESTION')
    const res = await retryRoute.POST(postReq(`/api/gestion/emails/${row.id}/retry`, {}), { params: Promise.resolve({ id: row.id }) })
    expect(res.status).toBe(403)
    const after = await db.emailLog.findUnique({ where: { id: row.id } })
    expect(after!.status).toBe('FAILED') // inchangé — la garde coupe avant la mutation
    expect(await db.auditLog.findFirst({ where: { action: 'EMAIL_RETRY', entityId: row.id } })).toBeNull()
  })
})

describe('rate limit — bucket gestion-email (10/min)', () => {
  it('10 consommations OK par IP, la 11e est bloquée (fenêtre 60 s)', async () => {
    const ip = '192.0.2.88'
    for (let i = 0; i < 10; i++) {
      expect(await checkRateLimit('gestion-email', ip)).toBe(true)
    }
    expect(await checkRateLimit('gestion-email', ip)).toBe(false)
    // reste bloqué dans la même fenêtre
    expect(await checkRateLimit('gestion-email', ip)).toBe(false)
  })
})
