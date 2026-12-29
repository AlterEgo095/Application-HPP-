/**
 * Tests Phase 7.5 — SMTP transactionnel (hpp-mailer.ts).
 * Mode dormant sans SMTP_* (comportement par défaut des tests) : notify() met
 * en file PENDING, deliverEmailNotification ne tente aucun envoi réseau.
 * Les chemins d'envoi réel sont testés avec un transport mocké (vi.mock) et
 * des notifications créées directement en DB (déterministe, sans fire-and-forget).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { renderEmailTemplate, deliverEmailNotification, retryPendingEmails, smtpConfigured } from '@/lib/hpp-mailer'
import { notify } from '@/lib/hpp-notify'

// Mock nodemailer : capture le transport créé et les envois
const sendMailMock = vi.fn()
vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn(() => ({ sendMail: sendMailMock })),
  },
}))

let seq = 0

async function seedUserClient() {
  seq++
  const user = await db.user.create({
    data: { email: `mail-${seq}-${Date.now()}@hpph.test`, passwordHash: 'x', name: 'Mail User', role: 'CLIENT' },
  })
  const client = await db.client.create({
    data: { id: `mail-cli-${seq}-${Date.now()}`, name: 'Mail Client', email: `mailcli-${seq}-${Date.now()}@hpph.test`, status: 'ACTIVE' },
  })
  await db.user.update({ where: { id: user.id }, data: { clientId: client.id } })
  return { user, client }
}

async function seedEmailNotification(user: { id: string } | null, client: { id: string } | null, extra?: { deliveryStatus?: string; retryCount?: number; meta?: string }) {
  return db.notification.create({
    data: {
      userId: user?.id,
      clientId: client?.id,
      type: 'QUOTE_SENT',
      channel: 'EMAIL',
      title: 'Devis DEV-2026-0001',
      body: 'Votre devis est disponible',
      deliveryStatus: extra?.deliveryStatus ?? 'PENDING',
      retryCount: extra?.retryCount ?? 0,
      meta: extra?.meta,
    },
  })
}

beforeEach(async () => {
  await cleanupDb()
  delete process.env.SMTP_HOST
  delete process.env.SMTP_USER
  delete process.env.SMTP_PASS
  sendMailMock.mockReset()
})

afterEach(() => {
  delete process.env.SMTP_HOST
  delete process.env.SMTP_USER
  delete process.env.SMTP_PASS
})

describe('hpp-mailer — mode dormant (sans SMTP)', () => {
  it('smtpConfigured() = false et aucun envoi tenté (statut PENDING intact)', async () => {
    expect(smtpConfigured()).toBe(false)
    const { user } = await seedUserClient()
    await notify({ userId: user.id, type: 'QUOTE_SENT', title: 'Devis', body: 'Corps', email: { to: user.email } })
    const rows = await db.notification.findMany({ where: { channel: 'EMAIL' } })
    expect(rows).toHaveLength(1)
    expect(rows[0].deliveryStatus).toBe('PENDING')
    const res = await deliverEmailNotification(rows[0].id)
    expect(res).toEqual({ sent: false, reason: 'SMTP_NOT_CONFIGURED' })
    const still = await db.notification.findUnique({ where: { id: rows[0].id } })
    expect(still?.deliveryStatus).toBe('PENDING')
    expect(still?.retryCount).toBe(0)
    expect(sendMailMock).not.toHaveBeenCalled()
  })

  it('retryPendingEmails est un no-op sans SMTP', async () => {
    const res = await retryPendingEmails()
    expect(res).toEqual({ attempted: 0, sent: 0, failed: 0, skipped: 0 })
  })
})

describe('hpp-mailer — envoi réel (SMTP mocké)', () => {
  it('délivre une notification EMAIL : SENT + sentAt + sendMail appelé avec le template', async () => {
    process.env.SMTP_HOST = 'smtp.test'
    process.env.SMTP_USER = 'u'
    process.env.SMTP_PASS = 'p'
    sendMailMock.mockResolvedValueOnce({ accepted: ['a@b.c'] })
    const { user } = await seedUserClient()
    const n = await seedEmailNotification(user, null, { meta: JSON.stringify({ url: '/portail/quotes' }) })
    const res = await deliverEmailNotification(n.id)
    expect(res.sent).toBe(true)
    expect(sendMailMock).toHaveBeenCalledTimes(1)
    expect(sendMailMock.mock.calls[0][0].to).toBe(user.email)
    expect(sendMailMock.mock.calls[0][0].html).toContain('Devis DEV-2026-0001')
    expect(sendMailMock.mock.calls[0][0].html).toContain('https://hpph.net/portail/quotes')
    const updated = await db.notification.findUnique({ where: { id: n.id } })
    expect(updated?.deliveryStatus).toBe('SENT')
    expect(updated?.sentAt).not.toBeNull()
  })

  it('échec SMTP : FAILED + retryCount incrémenté, notification conservée pour retry', async () => {
    process.env.SMTP_HOST = 'smtp.test'
    process.env.SMTP_USER = 'u'
    process.env.SMTP_PASS = 'p'
    sendMailMock.mockRejectedValueOnce(new Error('SMTP down'))
    const { client } = await seedUserClient()
    const n = await seedEmailNotification(null, client)
    const res = await deliverEmailNotification(n.id)
    expect(res).toEqual({ sent: false, reason: 'SMTP_ERROR' })
    const updated = await db.notification.findUnique({ where: { id: n.id } })
    expect(updated?.deliveryStatus).toBe('FAILED')
    expect(updated?.retryCount).toBe(1)
  })

  it('retryPendingEmails traite PENDING et FAILED ; respecte MAX_RETRY', async () => {
    process.env.SMTP_HOST = 'smtp.test'
    process.env.SMTP_USER = 'u'
    process.env.SMTP_PASS = 'p'
    sendMailMock.mockResolvedValue({})
    const { user } = await seedUserClient()
    const n1 = await seedEmailNotification(user, null)
    const n2 = await seedEmailNotification(user, null, { deliveryStatus: 'FAILED', retryCount: 2 })
    const n3 = await seedEmailNotification(user, null, { deliveryStatus: 'FAILED', retryCount: 3 })
    const res = await retryPendingEmails()
    expect(res.attempted).toBe(2) // n3 a atteint MAX_RETRY → exclu
    expect(res.sent).toBe(2)
    expect((await db.notification.findUnique({ where: { id: n1.id } }))?.deliveryStatus).toBe('SENT')
    expect((await db.notification.findUnique({ where: { id: n2.id } }))?.deliveryStatus).toBe('SENT')
    expect((await db.notification.findUnique({ where: { id: n3.id } }))?.deliveryStatus).toBe('FAILED') // intact
  })

  it('ne renvoie jamais SENT deux fois (idempotence)', async () => {
    process.env.SMTP_HOST = 'smtp.test'
    process.env.SMTP_USER = 'u'
    process.env.SMTP_PASS = 'p'
    const { user } = await seedUserClient()
    const n = await seedEmailNotification(user, null, { deliveryStatus: 'SENT' })
    const res = await deliverEmailNotification(n.id)
    expect(res).toEqual({ sent: false, reason: 'ALREADY_SENT' })
    expect(sendMailMock).not.toHaveBeenCalled()
  })

  it('notify() sans SMTP crée exactement 1 IN_APP SENT + 1 EMAIL PENDING', async () => {
    const { user } = await seedUserClient()
    await notify({ userId: user.id, type: 'PAYMENT_RECORDED', title: 'Paiement reçu', body: 'Merci', email: { to: user.email } })
    const all = await db.notification.findMany({ where: { userId: user.id } })
    expect(all).toHaveLength(2)
    expect(all.filter((x) => x.channel === 'IN_APP' && x.deliveryStatus === 'SENT')).toHaveLength(1)
    expect(all.filter((x) => x.channel === 'EMAIL' && x.deliveryStatus === 'PENDING')).toHaveLength(1)
    expect(sendMailMock).not.toHaveBeenCalled()
  })
})

describe('hpp-mailer — template HTML', () => {
  it('brandé, échappe le HTML du contenu, inclut le CTA', () => {
    const html = renderEmailTemplate('Facture <b>FAC-1</b>', 'Montant < 100 & en attente', '/portail/invoices', 'INVOICE_ISSUED')
    expect(html).toContain('HPP')
    expect(html).toContain('&lt;b&gt;')
    expect(html).toContain('&amp;')
    expect(html).toContain('href="https://hpph.net/portail/invoices"')
    expect(html).toContain('Ouvrir mon espace')
  })
  it('sans URL : pas de CTA', () => {
    const html = renderEmailTemplate('Titre', 'Corps', null, 'SHIPMENT_STATUS')
    expect(html).not.toContain('Ouvrir mon espace')
  })
})
