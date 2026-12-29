/**
 * Phase 7.5 GAP-ADMIN-4 — tests hpp-reports.ts.
 * Couvre : resolvePeriod (3m/6m/12m/all/custom), agrégations revenus (sum, group
 * by mois, trend, devises), top clients (CA facturé/payé/% recouvrement), expéditions
 * (mois/destinations/transporteurs/modes), méthodes de paiement (% + montants).
 *
 * DB : test-custom.db dédiée. next/headers mocké.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}))

import { db } from '@/lib/db'
import { hashPassword } from '@/lib/hpp-auth'
import {
  paymentMethodsReport,
  resolvePeriod,
  revenueReport,
  shipmentsReport,
  topClientsReport,
} from '@/lib/hpp-reports'
import { cleanupDb } from './cleanup'

const ADMIN = { sub: '', role: 'ADMIN' }

let c1 = ''
let c2 = ''
let inv1 = ''
let inv2 = ''

function monthAgo(m: number, day = 15): Date {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, day, 12))
}

beforeAll(async () => {
  await cleanupDb()
  const admin = await db.user.create({
    data: { email: `p75-rep-${Date.now()}@test.hpph.net`, passwordHash: await hashPassword('Rep!2026x'), name: 'Rep Admin', role: 'ADMIN' },
  })
  ADMIN.sub = admin.id
  const a = await db.client.create({ data: { name: 'Alpha Trading', status: 'ACTIVE' } })
  c1 = a.id
  const b = await db.client.create({ data: { name: 'Beta Import', status: 'ACTIVE' } })
  c2 = b.id

  // Factures : Alpha 1000 (mois-1), Beta 500 (mois-1), Alpha 2000 (mois-0)
  const i1 = await db.invoice.create({
    data: { number: 'FAC-2026-R0001', clientId: c1, status: 'ISSUED', currency: 'USD', subtotal: 1000, total: 1000, issuedAt: monthAgo(1), createdAt: monthAgo(1), createdBy: ADMIN.sub },
  })
  inv1 = i1.id
  const i2 = await db.invoice.create({
    data: { number: 'FAC-2026-R0002', clientId: c2, status: 'ISSUED', currency: 'USD', subtotal: 500, total: 500, issuedAt: monthAgo(1), createdAt: monthAgo(1), createdBy: ADMIN.sub },
  })
  inv2 = i2.id
  await db.invoice.create({
    data: { number: 'FAC-2026-R0003', clientId: c1, status: 'ISSUED', currency: 'USD', subtotal: 2000, total: 2000, issuedAt: monthAgo(0), createdAt: monthAgo(0), createdBy: ADMIN.sub },
  })
  // Facture VOID → exclue
  await db.invoice.create({
    data: { number: 'FAC-2026-R0004', clientId: c1, status: 'VOID', currency: 'USD', subtotal: 9999, total: 9999, issuedAt: monthAgo(0), createdAt: monthAgo(0), createdBy: ADMIN.sub },
  })

  // Paiements : Alpha 800 (mois-2, M_PESA), Alpha 1200 (mois-0, ORANGE), Beta 300 (mois-0, CASH), annulé 500 (exclu)
  await db.payment.create({ data: { reference: 'PAY-R0001', clientId: c1, invoiceId: inv1, amount: 800, currency: 'USD', method: 'M_PESA', paidAt: monthAgo(2), status: 'COMPLETED', createdBy: ADMIN.sub } })
  await db.payment.create({ data: { reference: 'PAY-R0002', clientId: c1, invoiceId: inv1, amount: 1200, currency: 'USD', method: 'ORANGE', paidAt: monthAgo(0), status: 'COMPLETED', createdBy: ADMIN.sub } })
  await db.payment.create({ data: { reference: 'PAY-R0003', clientId: c2, invoiceId: inv2, amount: 300, currency: 'USD', method: 'CASH', paidAt: monthAgo(0), status: 'COMPLETED', createdBy: ADMIN.sub } })
  await db.payment.create({ data: { reference: 'PAY-R0004', clientId: c1, invoiceId: inv1, amount: 500, currency: 'USD', method: 'VIREMENT', paidAt: monthAgo(0), status: 'CANCELLED', createdBy: ADMIN.sub } })

  // Expéditions
  await db.shipment.create({ data: { number: 'EXP-2026-R001', trackingId: 'TRK-R001', clientId: c1, origin: 'Guangzhou', destination: 'Kinshasa', mode: 'SEA', status: 'IN_TRANSIT', carrier: 'MSC', createdAt: monthAgo(1) } })
  await db.shipment.create({ data: { number: 'EXP-2026-R002', trackingId: 'TRK-R002', clientId: c1, origin: 'Dubaï', destination: 'Kinshasa', mode: 'AIR', status: 'DELIVERED', carrier: 'DHL', createdAt: monthAgo(0) } })
  await db.shipment.create({ data: { number: 'EXP-2026-R003', trackingId: 'TRK-R003', clientId: c2, origin: 'Paris', destination: 'Lubumbashi', mode: 'AIR', status: 'IN_TRANSIT', carrier: 'DHL', createdAt: monthAgo(0) } })
  await db.shipment.create({ data: { number: 'EXP-2026-R004', trackingId: 'TRK-R004', clientId: c1, origin: 'Guangzhou', destination: 'Kinshasa', mode: 'SEA', status: 'CANCELLED', createdAt: monthAgo(0) } })
})

afterAll(async () => {
  await cleanupDb()
  await db.$disconnect()
})

describe('resolvePeriod', () => {
  it('12m → fenêtre de 12 mois glissants', () => {
    const r = resolvePeriod('12m')
    expect(r.dateFrom).not.toBeNull()
    const months = (r.dateTo.getUTCFullYear() - r.dateFrom!.getUTCFullYear()) * 12 + r.dateTo.getUTCMonth() - r.dateFrom!.getUTCMonth()
    expect(months).toBe(11) // 1er du mois M-11 → aujourd'hui
  })
  it('all → dateFrom null', () => {
    expect(resolvePeriod('all').dateFrom).toBeNull()
  })
  it('custom avec dateFrom/dateTo', () => {
    const r = resolvePeriod('custom', '2026-01-01T00:00:00Z', '2026-03-31T00:00:00Z')
    expect(r.dateFrom!.getUTCFullYear()).toBe(2026)
    expect(r.dateFrom!.getUTCMonth()).toBe(0)
  })
})

describe('revenueReport', () => {
  it('somme Payment COMPLETED seulement (CANCELLED exclu)', async () => {
    const r = await revenueReport(resolvePeriod('all'))
    expect(r.total).toBe(2300) // 800 + 1200 + 300
    expect(r.currencyBreakdown[0]).toMatchObject({ currency: 'USD' })
  })

  it('séries mensuelles complètes sans trous (12m)', async () => {
    const r = await revenueReport(resolvePeriod('12m'))
    expect(r.months.length).toBe(12)
    const sumMonths = r.months.reduce((s, m) => s + m.revenue, 0)
    expect(sumMonths).toBeCloseTo(2300, 0)
    // mois -2 : 800 ; mois courant : 1500
    const cur = r.months[r.months.length - 1]
    expect(cur.revenue).toBe(1500)
    expect(cur.payments).toBe(2)
  })

  it('moyenne mensuelle + trend calculés', async () => {
    const r = await revenueReport(resolvePeriod('all'))
    expect(r.average).toBeGreaterThan(0)
    expect(r.trendPct).toBeTypeOf('number')
  })

  it('période 3m → 3 points', async () => {
    const r = await revenueReport(resolvePeriod('3m'))
    expect(r.months.length).toBe(3)
  })
})

describe('topClientsReport', () => {
  it('CA facturé DESC, VOID exclu, % recouvrement correct', async () => {
    const r = await topClientsReport(resolvePeriod('all'), 10)
    // Alpha : 1000 + 2000 = 3000 facturé, 2000 payé → 66.7%
    const alpha = r.items.find((i) => i.name === 'Alpha Trading')!
    expect(alpha.invoiced).toBe(3000)
    expect(alpha.paid).toBe(2000)
    expect(alpha.recoveryPct).toBe(67)
    // Beta : 500 facturé, 300 payé → 60%
    const beta = r.items.find((i) => i.name === 'Beta Import')!
    expect(beta.invoiced).toBe(500)
    expect(beta.recoveryPct).toBe(60)
    // ordre DESC
    expect(r.items[0].invoiced).toBeGreaterThanOrEqual(r.items[r.items.length - 1].invoiced)
  })

  it('limit appliqué', async () => {
    const r = await topClientsReport(resolvePeriod('all'), 1)
    expect(r.items.length).toBe(1)
    expect(r.items[0].name).toBe('Alpha Trading')
  })

  it('compte expéditions par client', async () => {
    const r = await topClientsReport(resolvePeriod('all'))
    expect(r.items.find((i) => i.clientId === c1)!.shipments).toBe(2) // 3 créées, 1 CANCELLED
  })
})

describe('shipmentsReport', () => {
  it('volume mensuel, destinations, transporteurs, modes (CANCELLED exclu)', async () => {
    const r = await shipmentsReport(resolvePeriod('all'))
    expect(r.total).toBe(3)
    expect(r.topDestinations[0]).toMatchObject({ destination: 'Kinshasa', count: 2 })
    expect(r.topCarriers[0]).toMatchObject({ carrier: 'DHL', count: 2 })
    const modes = r.byMode.map((m) => m.mode)
    expect(modes).toEqual(expect.arrayContaining(['SEA', 'AIR']))
    expect(r.byMode.find((m) => m.mode === 'SEA')!.count).toBe(1) // le SEA CANCELLED exclu
  })

  it('séries mensuelles sans trous', async () => {
    const r = await shipmentsReport(resolvePeriod('12m'))
    expect(r.months.length).toBe(12)
    expect(r.months.reduce((s, m) => s + m.count, 0)).toBe(3)
  })
})

describe('paymentMethodsReport', () => {
  it('répartition avec % (CANCELLED exclu, labels FR)', async () => {
    const r = await paymentMethodsReport(resolvePeriod('all'))
    expect(r.total).toBe(2300)
    const mpesa = r.items.find((m) => m.method === 'M-Pesa')!
    expect(mpesa.total).toBe(800)
    expect(mpesa.pct).toBe(34.8)
    expect(r.items[0].total).toBeGreaterThanOrEqual(r.items[r.items.length - 1].total)
  })
})
