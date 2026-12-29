/**
 * Phase 7.8 — coverage hpp-dashboard (getDashboardData) :
 * KPIs (demandes 24 h/Δ, clients, devis, factures, paiements, conversion, impayés,
 * top débiteurs), chart 30 jours (volume + revenus), tâches (overdue/today/upcoming
 * par assigné — ADMIN voit tout), à-traiter (factures >30j, commandes >3j, devis
 * envoyés >3j), demandes récentes, colis récents.
 * DB test-custom.db dédiée. Assertions scoping sur les entités semées (parallèle safe).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { cleanupDb } from './cleanup'
import { getDashboardData } from '@/lib/hpp-dashboard'

const DAY = 86400_000
let adminId = ''
let commercialId = ''
let clientIdA = ''
let clientIdB = ''
let overdueFollowUpId = ''
let oldPendingOrderId = ''
let overdueInvoiceId = ''
let debtorInvoiceId = ''
let sentQuoteId = ''
let newRequestRef = ''

beforeAll(async () => {
  await cleanupDb()
  const sfx = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const admin = await db.user.create({ data: { email: `dash-admin-${sfx}@test.hpp`, passwordHash: 'x', name: 'Dash Admin', role: 'ADMIN', isActive: true } })
  adminId = admin.id
  const comm = await db.user.create({ data: { email: `dash-comm-${sfx}@test.hpp`, passwordHash: 'x', name: 'Dash Comm', role: 'COMMERCIAL', isActive: true } })
  commercialId = comm.id
  const ca = await db.client.create({ data: { name: `Dash Client A ${sfx}`, status: 'ACTIVE' } })
  clientIdA = ca.id
  const cb = await db.client.create({ data: { name: `Dash Client B ${sfx}`, status: 'PENDING' } })
  clientIdB = cb.id

  // Demande de devis NEW — récente (24 h) + référence unique pour retrouver dans recentRequests
  newRequestRef = `HPP-2026-D${sfx.toUpperCase()}`
  await db.quoteRequest.create({
    data: { reference: newRequestRef, name: 'Demande Dashboard', contact: '+243999000111', service: 'FRET_AERIEN', destination: 'Dubaï', consent: true, status: 'NEW' },
  })
  // Demande d'il y a ~30 h (fenêtre prev24h) pour le delta
  await db.quoteRequest.create({
    data: {
      reference: `HPP-2026-P${sfx.toUpperCase()}`, name: 'Demande hier', contact: 'x', service: 'GROUPAGE', consent: true, status: 'NEW',
      createdAt: new Date(Date.now() - 30 * 3600_000),
    },
  })

  // Devis SENT (envoyé il y a 4 jours → toProcess.quotesSent ; sentAt ce mois → conversion)
  sentQuoteId = (
    await db.quote.create({
      data: {
        number: `DEV-DASH-${sfx}`, clientId: clientIdA, status: 'SENT', currency: 'USD', subtotal: 500, total: 500,
        sentAt: new Date(Date.now() - 4 * DAY), createdBy: commercialId,
      },
    })
  ).id
  // Devis ACCEPTED ce mois (KPI 6)
  await db.quote.create({
    data: {
      number: `DEV-DASH-A${sfx}`, clientId: clientIdA, status: 'ACCEPTED', currency: 'USD', subtotal: 300, total: 300,
      sentAt: new Date(Date.now() - 6 * DAY), acceptedAt: new Date(Date.now() - 2 * DAY), createdBy: commercialId,
    },
  })

  // Factures ISSUED — payée, impayée (top débiteur), en retard > 30 j
  const paid = await db.invoice.create({
    data: { number: `FAC-DASH-P${sfx}`, draftRef: `DASH-DRAFT-${sfx}-1`, clientId: clientIdA, status: 'ISSUED', currency: 'USD', subtotal: 100, total: 100, amountPaid: 100, issuedAt: new Date(), createdBy: adminId },
  })
  await db.payment.create({ data: { reference: `REC-DASH-${sfx}-1`, clientId: clientIdA, invoiceId: paid.id, amount: 100, currency: 'USD', method: 'CASH', paidAt: new Date(), status: 'COMPLETED', createdBy: adminId } })
  const debtor = await db.invoice.create({
    data: { number: `FAC-DASH-D${sfx}`, draftRef: `DASH-DRAFT-${sfx}-2`, clientId: clientIdA, status: 'ISSUED', currency: 'USD', subtotal: 400, total: 400, amountPaid: 150, issuedAt: new Date(), dueAt: new Date(Date.now() - 2 * DAY), createdBy: adminId },
  })
  debtorInvoiceId = debtor.id
  await db.payment.create({
    data: {
      reference: `REC-DASH-${sfx}-2`, clientId: clientIdA, invoiceId: debtor.id, amount: 250, currency: 'USD', method: 'VIREMENT',
      externalRef: 'VIR-001', paidAt: new Date(Date.now() - 35 * DAY), status: 'COMPLETED', createdBy: adminId,
    },
  }) // paiement mois précédent → paymentsDelta
  const overdueInv = await db.invoice.create({
    data: { number: `FAC-DASH-O${sfx}`, draftRef: `DASH-DRAFT-${sfx}-3`, clientId: clientIdB, status: 'ISSUED', currency: 'USD', subtotal: 200, total: 200, amountPaid: 0, issuedAt: new Date(Date.now() - 40 * DAY), dueAt: new Date(Date.now() - 35 * DAY), createdBy: adminId },
  })
  overdueInvoiceId = overdueInv.id

  // Commande PENDING ancienne (> 3 jours) + commande récente
  oldPendingOrderId = (
    await db.order.create({
      data: { number: `CMD-DASH-O${sfx}`, clientId: clientIdA, status: 'PENDING', currency: 'USD', subtotal: 100, total: 100, createdBy: commercialId, createdAt: new Date(Date.now() - 5 * DAY) },
    })
  ).id
  await db.order.create({
    data: { number: `CMD-DASH-R${sfx}`, clientId: clientIdA, status: 'PENDING', currency: 'USD', subtotal: 50, total: 50, createdBy: commercialId },
  })

  // Colis en transit + colis récent (recentShipments)
  await db.shipment.create({
    data: { clientId: clientIdA, number: `EXP-DASH-1${sfx}`, trackingId: `TRK-DASH-1${sfx}`, status: 'IN_TRANSIT', origin: 'Kinshasa', destination: 'Shanghai' },
  })
  await db.shipment.create({
    data: { clientId: clientIdB, number: `EXP-DASH-2${sfx}`, trackingId: `TRK-DASH-2${sfx}`, status: 'CUSTOMS', origin: 'Kinshasa', destination: 'Dubaï' },
  })

  // Tâches : en retard (admin), aujourd'hui (comm), à venir (admin), faite (ne compte pas)
  overdueFollowUpId = (
    await db.followUp.create({
      data: { clientId: clientIdA, assigneeId: adminId, title: 'Dash tâche en retard', dueAt: new Date(Date.now() - DAY), status: 'PENDING', createdBy: adminId },
    })
  ).id
  await db.followUp.create({
    data: { clientId: clientIdA, assigneeId: commercialId, title: 'Dash tâche du jour', dueAt: new Date(), status: 'PENDING', createdBy: adminId },
  })
  await db.followUp.create({
    data: { clientId: clientIdA, assigneeId: adminId, title: 'Dash tâche à venir', dueAt: new Date(Date.now() + 2 * DAY), status: 'PENDING', createdBy: adminId },
  })
  await db.followUp.create({
    data: { clientId: clientIdA, assigneeId: adminId, title: 'Dash tâche faite', dueAt: new Date(Date.now() - DAY), status: 'DONE', completedAt: new Date(), completedBy: adminId, createdBy: adminId },
  })

  // Notification in-app non lue (admin)
  await db.notification.create({
    data: { userId: adminId, type: 'DASH_TEST', channel: 'IN_APP', title: 't', body: 'b', deliveryStatus: 'SENT' },
  })
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('getDashboardData — ADMIN (Phase 7.8)', () => {
  it('structure complète + KPIs cohérents avec les données semées', async () => {
    const d = await getDashboardData(adminId, true)

    // KPIs présents et numériques
    expect(d.kpis.newRequests24h).toBeGreaterThanOrEqual(1)
    expect(d.kpis.clientsActive).toBeGreaterThanOrEqual(1)
    expect(d.kpis.clientsPending).toBeGreaterThanOrEqual(1)
    expect(d.kpis.quotesPending).toBeGreaterThanOrEqual(1)
    expect(d.kpis.shipmentsTransit).toBeGreaterThanOrEqual(2)
    expect(d.kpis.revenueMonth).toBeGreaterThanOrEqual(100) // facture payée ce mois
    expect(d.kpis.invoicesIssuedMonth).toBeGreaterThanOrEqual(2) // payée + débiteur émises ce mois
    expect(d.kpis.invoicesIssuedMonthTotal).toBeGreaterThanOrEqual(500)
    expect(d.kpis.paymentsMonth).toBeGreaterThanOrEqual(100)
    expect(d.kpis.unreadNotifs).toBeGreaterThanOrEqual(1)
    // prev24h fenêtre (48h→24h) semée (demande à ~30 h) → delta toujours calculé (non null)
    expect(d.kpis.requests24hDelta).not.toBeNull()
    expect(typeof d.kpis.requests24hDelta).toBe('number')

    // KPI 6-9 : conversion, impayés, top débiteurs
    expect(d.kpis.quotesAcceptedMonth).toBeGreaterThanOrEqual(1)
    expect(d.kpis.quotesAcceptedMonthTotal).toBeGreaterThanOrEqual(300)
    expect(d.kpis.conversionRate).not.toBeNull()
    expect(d.kpis.invoicesUnpaid).toBeGreaterThanOrEqual(2)
    expect(d.kpis.invoicesUnpaidTotal).toBeGreaterThanOrEqual(450) // 250 (débiteur) + 200 (overdue)
    const debtor = d.kpis.topDebtors.find((t) => t.balance > 0)
    expect(debtor).toBeDefined()
    expect(debtor!.balance).toBe(250)

    // Charts : 30 jours
    expect(d.chart).toHaveLength(30)
    expect(d.revenueChart).toHaveLength(30)
    expect(d.chart.every((p) => typeof p.day === 'string' && p.day.length === 10)).toBe(true)

    // Tâches : admin voit tout
    expect(d.tasks.overdue.some((t) => t.id === overdueFollowUpId)).toBe(true)
    expect(d.tasks.overdueCount).toBeGreaterThanOrEqual(1)
    expect(d.tasks.today.length).toBeGreaterThanOrEqual(1)
    expect(d.tasks.upcomingCount).toBeGreaterThanOrEqual(1)
    for (const t of d.tasks.overdue) {
      expect(t.clientName).toBeTruthy()
      expect(t.clientId).toBeTruthy()
    }

    // À traiter
    expect(d.toProcess.invoicesOverdue.some((i) => i.id === overdueInvoiceId)).toBe(true)
    const overdueRow = d.toProcess.invoicesOverdue.find((i) => i.id === overdueInvoiceId)!
    expect(overdueRow.daysLate).toBeGreaterThanOrEqual(35)
    expect(d.toProcess.ordersPending.some((o) => o.id === oldPendingOrderId)).toBe(true)
    const oldOrder = d.toProcess.ordersPending.find((o) => o.id === oldPendingOrderId)!
    expect(oldOrder.daysSince).toBeGreaterThanOrEqual(5)
    expect(d.toProcess.quotesSent.some((q) => q.id === sentQuoteId)).toBe(true)
    const sentQuote = d.toProcess.quotesSent.find((q) => q.id === sentQuoteId)!
    expect(sentQuote.daysSince).toBeGreaterThanOrEqual(4)
    expect(d.toProcess.requests.some((r) => r.reference === newRequestRef)).toBe(true)

    // Récents
    expect(d.recentRequests.some((r) => r.reference === newRequestRef)).toBe(true)
    expect(d.recentRequests.some((r) => r.destination === 'Dubaï')).toBe(true)
    expect(d.recentShipments.length).toBeGreaterThanOrEqual(2)
    for (const s of d.recentShipments) {
      expect(s.number).toMatch(/^EXP-/)
      expect(typeof s.updatedAt).toBe('string')
    }
  })
})

describe('getDashboardData — scope non-admin (Phase 7.8)', () => {
  it('tasks limitées aux assignees de l’utilisateur ; ADMIN voit toutes les tâches', async () => {
    const dComm = await getDashboardData(commercialId, false)
    for (const t of dComm.tasks.overdue) {
      // la tâche en retard est assignée à l'admin → jamais visible par le commercial
      expect(t.id).not.toBe(overdueFollowUpId)
    }
    expect(dComm.tasks.today.length).toBeGreaterThanOrEqual(1) // sa tâche du jour

    const dAdmin = await getDashboardData(adminId, true)
    expect(dAdmin.tasks.overdue.some((t) => t.id === overdueFollowUpId)).toBe(true)
  })
})
