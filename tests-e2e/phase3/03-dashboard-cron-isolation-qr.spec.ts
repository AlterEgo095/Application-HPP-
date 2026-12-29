/**
 * Phase 3 — dashboard KPI, cron daily, isolation A↔B, non-régression QR (15-18).
 * S15 GET /api/gestion/dashboard → KPIs cohérents après données créées
 * S16 POST /api/cron/daily (Bearer CRON_SECRET du .env) → expiration + overdue
 * S17 isolation portail A↔B : B ne voit pas les devis de A (404, pas de leak)
 * S18 non-régression QR : /api/gestion/scan/[reference] 200 (+ health + landing)
 */
import { test, expect } from '@playwright/test'
import { readFileSync } from 'fs'
import {
  p7Session, p7CloseSessions, p7CreateClient, p7CreateQuote, p7SendQuote,
  p7CreateInvoice, p7IssueInvoice, P7Cleaner, prisma, BASE,
} from '../p7/helpers'

const cleaner = new P7Cleaner()

/** CRON_SECRET lu dans le .env local (même source que le serveur dev). */
function cronSecret(): string {
  const raw = readFileSync('/home/z/my-project/.env', 'utf8')
  const line = raw.split('\n').find((l) => l.startsWith('CRON_SECRET='))
  if (!line || line.split('=')[1]?.length < 24) {
    throw new Error('CRON_SECRET absente/trop courte dans .env — le cron daily répond 500 CRON_SECRET_MISSING sinon')
  }
  return line.split('=')[1].trim()
}

test.describe('Phase 3 — dashboard + cron + isolation + QR', () => {
  let staff: Awaited<ReturnType<typeof p7Session>>
  let clientA: Awaited<ReturnType<typeof p7Session>>
  let clientB: Awaited<ReturnType<typeof p7Session>>
  let clientAId = ''
  let crmClientId = ''

  test.beforeAll(async ({ browser }) => {
    staff = await p7Session(browser, 'staff')
    clientA = await p7Session(browser, 'clientA')
    clientB = await p7Session(browser, 'clientB')
    clientAId = clientA.clientId!
    const created = await p7CreateClient(staff.request, 'P7TEST Dashboard')
    crmClientId = created.id
    cleaner.addClient(crmClientId)
  })

  test('S15 — dashboard KPI : structure complète + valeurs cohérentes', async () => {
    // données fraîches pour rendre les KPIs observables
    const quote = await p7CreateQuote(staff.request, crmClientId)
    cleaner.addQuote(quote.id)
    await p7SendQuote(staff.request, quote.id)
    const inv = await p7CreateInvoice(staff.request, crmClientId)
    cleaner.addInvoice(inv.id)
    await p7IssueInvoice(staff.request, inv.id)

    const res = await staff.request.get('/api/gestion/dashboard')
    expect(res.status()).toBe(200)
    const data = (await res.json()) as {
      kpis: Record<string, number | null>
      chart: { day: string; count: number }[]
      tasks: { overdue: unknown[]; overdueCount: number }
      toProcess: { requests: unknown[]; invoicesOverdue: unknown[]; ordersPending: unknown[] }
      recentRequests: unknown[]
      recentShipments: unknown[]
    }
    // KPIs Phase 2 + Phase 3 présents et numériques
    for (const key of [
      'clientsActive', 'quotesPending', 'shipmentsTransit', 'revenueMonth',
      'quotesAcceptedMonth', 'invoicesUnpaid', 'paymentsMonth', 'invoicesIssuedMonth',
    ]) {
      expect(data.kpis, `kpis.${key} manquant`).toHaveProperty(key)
      const v = data.kpis[key]
      expect(v === null || typeof v === 'number', `kpis.${key} non numérique`).toBe(true)
    }
    expect(data.kpis.clientsActive).toBeGreaterThanOrEqual(1) // seed démo + clients P7TEST
    expect(Array.isArray(data.chart) && data.chart.length > 0).toBe(true)
    expect(Array.isArray(data.recentShipments)).toBe(true)
    expect(Array.isArray(data.toProcess.ordersPending)).toBe(true)

    // RBAC : le dashboard est interdit aux clients et aux anonymes
    expect((await clientA.request.get('/api/gestion/dashboard')).status()).toBe(403)
  })

  test('S16 — cron daily : Bearer secret → 200 + expiration devis + overdue facture', async () => {
    const secret = cronSecret()

    // garde d'auth : sans/mauvais Bearer → 401
    const noAuth = await staff.request.post('/api/cron/daily')
    expect([401, 500]).toContain(noAuth.status()) // 401 si secret configuré, 500 si absent
    const badAuth = await staff.request.post('/api/cron/daily', {
      headers: { authorization: 'Bearer mauvais-secret-invalide-0123456789' },
    })
    expect([401, 500]).toContain(badAuth.status())

    // 1) devis SENT échu → EXPIRED par le cron
    const quote = await p7CreateQuote(staff.request, crmClientId)
    cleaner.addQuote(quote.id)
    await p7SendQuote(staff.request, quote.id)
    const past = new Date(Date.now() - 24 * 3600 * 1000)
    await prisma().quote.update({ where: { id: quote.id }, data: { expiresAt: past } })

    // 2) facture ISSUED en retard (dueAt passée, non payée) → INVOICE_OVERDUE
    const inv = await p7CreateInvoice(staff.request, crmClientId, { dueAt: past.toISOString() })
    cleaner.addInvoice(inv.id)
    const issued = await p7IssueInvoice(staff.request, inv.id)

    const res = await staff.request.post('/api/cron/daily', {
      headers: { authorization: `Bearer ${secret}` },
    })
    expect(res.status()).toBe(200)
    const body = (await res.json()) as { ok: boolean; expired: string[]; overdue: string[]; ranAt: string }
    expect(body.ok).toBe(true)
    expect(body.expired).toContain(quote.number) // effet expiration visible
    expect(body.overdue.some((n) => n.includes(issued.number!))).toBe(true) // effet overdue visible

    // état en DB après cron
    const expiredQuote = await prisma().quote.findUnique({ where: { id: quote.id }, select: { status: true } })
    expect(expiredQuote?.status).toBe('EXPIRED')

    // notification staff INVOICE_OVERDUE créée
    const notif = await prisma().notification.findFirst({
      where: { type: 'INVOICE_OVERDUE', createdAt: { gte: new Date(Date.now() - 60_000) } },
      select: { id: true, title: true },
    })
    expect(notif).toBeTruthy()
    await prisma().notification.deleteMany({ where: { id: notif?.id } })
  })

  test('S17 — isolation portail A↔B : B ne voit pas les devis de A (404)', async () => {
    const quote = await p7CreateQuote(staff.request, clientAId)
    cleaner.addQuote(quote.id)
    await p7SendQuote(staff.request, quote.id)

    // contrôle positif : A voit son devis
    const own = await clientA.request.get(`/api/portail/quotes/${quote.id}`)
    expect(own.status()).toBe(200)

    // B → 404 (pas d'existence leak)
    const cross = await clientB.request.get(`/api/portail/quotes/${quote.id}`)
    expect(cross.status()).toBe(404)

    // la liste de B ne fuit jamais l'id de A
    const listB = await (await clientB.request.get('/api/portail/quotes')).text()
    expect(listB.includes(quote.id)).toBe(false)

    // B ne peut pas accepter un devis de A non plus
    const steal = await clientB.request.post(`/api/portail/quotes/${quote.id}/accept`, { data: {} })
    expect(steal.status()).toBe(404)
  })

  test('S18 — non-régression QR : scan par trackingId + health + landing 200', async () => {
    // Le flux QR de l'app = camera-scanner (jsqr) → GET /api/gestion/scan/[reference].
    // Aucune route publique /qr/* n'existe : la non-régression cible le résolveur de scan.
    const t0 = Date.now()
    const byTracking = await staff.request.get('/api/gestion/scan/TRK-HPP-DEMO01')
    expect(byTracking.status()).toBe(200)
    const body = (await byTracking.json()) as { shipment: { number: string; trackingId: string }; url: string }
    expect(body.shipment.number).toBe('EXP-2026-0001')
    expect(body.shipment.trackingId).toBe('TRK-HPP-DEMO01')
    expect(body.url).toMatch(/^\/gestion\/shipments\//)

    const byNumber = await staff.request.get('/api/gestion/scan/EXP-2026-0001')
    expect(byNumber.status()).toBe(200)
    expect(((await byNumber.json()) as { shipment: { number: string } }).shipment.number).toBe('EXP-2026-0001')

    // code inconnu → 404 (+ audit SCAN_MISS)
    const unknown = await staff.request.get('/api/gestion/scan/P7TEST-CODE-INCONNU')
    expect(unknown.status()).toBe(404)

    expect(Date.now() - t0).toBeLessThan(3000) // résolution instantanée (scan fluide)

    // sanity app : health + landing répondent 200
    expect((await staff.request.get('/api/health')).status()).toBe(200)
    const landing = await staff.request.get(BASE)
    expect(landing.status()).toBe(200)
  })

  test.afterAll(async () => {
    await cleaner.flush()
    await p7CloseSessions()
  })
})
