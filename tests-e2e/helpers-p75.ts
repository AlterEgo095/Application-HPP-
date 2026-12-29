/**
 * Helpers Playwright Phase 7.5 — session ADMIN (TOTP déterministe) + seed DB.
 *
 * Stratégie : un ADMIN de test dédié (admin-e2e@hpph.net) est créé/maintenu
 * directement en base avec un secret TOTP FIXE → le test génère le code avec
 * otplib (même lib que le serveur) et se connecte par API. La session
 * COMMERCIAL historique (commercial@hpph.net) n'est JAMAIS mutée.
 */
import { type APIRequestContext, type Browser, type Page } from '@playwright/test'
import { generateSync } from 'otplib'

export const BASE = process.env.BASE_URL ?? 'http://localhost:3000'

// Secret base32 fixe (tests uniquement) — 32 chars pour éviter tout rejet.
export const ADMIN_E2E = {
  email: 'admin-e2e@hpph.net',
  password: 'HppE2EAdmin2026!',
  name: 'E2E Admin',
  totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
}

export const EMPTY_STATE = { cookies: [] as never[], origins: [] as never[] }

const COMMERCIAL = { email: 'commercial@hpph.net', password: 'HppCommercial2026!' }

/** Secret TOTP FIXE du commercial de test — partagé par global-setup et les
 *  specs qui login-ent par API (jamais de reset mid-suite → sessions stables). */
export const COMMERCIAL_TOTP_SECRET = 'KBZWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'

/** Crée/maintient l'ADMIN de test avec le secret TOTP fixe (upsert déterministe)
 *  + relève le rate limit login à 30/min pour la durée de la suite (D-P7.5-7 :
 *  `rate_limit_login` est une config entreprise pilotable par l'ADMIN). */
export async function ensureAdminUser() {
  const { PrismaClient } = await import('@prisma/client')
  const bcrypt = (await import('bcryptjs')).default
  const db = new PrismaClient()
  try {
    const hash = await bcrypt.hash(ADMIN_E2E.password, 10)
    await db.user.upsert({
      where: { email: ADMIN_E2E.email },
      update: { passwordHash: hash, role: 'ADMIN', isActive: true, totpSecret: ADMIN_E2E.totpSecret, tokenVersion: 0 },
      create: { email: ADMIN_E2E.email, passwordHash: hash, name: ADMIN_E2E.name, role: 'ADMIN', totpSecret: ADMIN_E2E.totpSecret },
    })
    await db.companyConfig.upsert({
      where: { key: 'rate_limit_login' },
      update: { value: '30' },
      create: { key: 'rate_limit_login', value: '30', type: 'NUMBER', category: 'SYSTEM', label: 'Rate limit login (tentatives/min)', required: true },
    })
    // secret TOTP fixe du commercial (sessions stables pour les specs qui login-ent par API)
    await db.user.update({
      where: { email: COMMERCIAL.email },
      data: { totpSecret: COMMERCIAL_TOTP_SECRET },
    })
    // avance le compteur FAC au-delà des PDFs figés sur disque (0001/0002 des
    // phases précédentes) → évite 403 PDF_ALREADY_FROZEN à l'émission e2e
    const year = new Date().getFullYear()
    const counter = await db.sequenceCounter.findUnique({ where: { type_year: { type: 'FAC', year } } })
    const current = Math.max(counter?.current ?? 0, 50)
    await db.sequenceCounter.upsert({
      where: { type_year: { type: 'FAC', year } },
      update: { current },
      create: { type: 'FAC', year, current },
    })
  } finally {
    await db.$disconnect()
  }
}

/** Code TOTP courant (otplib v13 — generateSync, mêmes defaults que le serveur). */
function totpNow(): string {
  return generateSync({ secret: ADMIN_E2E.totpSecret })
}

/** Login ADMIN par API (contexte isolé, TOTP généré à la volée). */
export async function loginAdmin(browser: Browser): Promise<{ request: APIRequestContext; ctx: Awaited<ReturnType<Browser['newContext']>>; page: Page }> {
  const ctx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE, viewport: { width: 390, height: 844 } })
  const res = await ctx.request.post('/api/auth/gestion/login', {
    data: { email: ADMIN_E2E.email, password: ADMIN_E2E.password, totpCode: totpNow() },
  })
  if (!res.ok()) {
    // frontière de fenêtre TOTP (1/30) : retry après 31 s — rare
    await new Promise((r) => setTimeout(r, 31_000))
    const retry = await ctx.request.post('/api/auth/gestion/login', {
      data: { email: ADMIN_E2E.email, password: ADMIN_E2E.password, totpCode: totpNow() },
    })
    if (!retry.ok()) throw new Error(`login ADMIN → ${retry.status()} ${await retry.text()}`)
  }
  // page pour la navigation UI (cookies chargés dans le contexte)
  const page = await ctx.newPage()
  return { request: ctx.request, ctx, page }
}

/** Login COMMERCIAL par API (compte historique, déjà enrôlé). */
export async function loginCommercialApi(browser: Browser): Promise<{ request: APIRequestContext; ctx: Awaited<ReturnType<Browser['newContext']>> }> {
  const ctx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE })
  const res = await ctx.request.post('/api/auth/gestion/login', { data: { email: COMMERCIAL.email, password: COMMERCIAL.password } })
  if (!res.ok()) throw new Error(`login COMMERCIAL → ${res.status()} ${await res.text()}`)
  return { request: ctx.request, ctx }
}

/** Crée un staff jetable via l'API ADMIN (password connu retourné). */
export async function adminCreateStaff(request: APIRequestContext, name: string, role: 'COMMERCIAL' | 'OPERATIONS' | 'ADMIN' = 'COMMERCIAL') {
  const stamp = Date.now().toString(36)
  const email = `e2e-${role.toLowerCase()}-${stamp}@hpph.net`
  const password = `E2e${stamp}!Pass2026`
  const res = await request.post('/api/gestion/users', { data: { name, email, role, password } })
  if (!res.ok()) throw new Error(`create staff → ${res.status()} ${await res.text()}`)
  const json = (await res.json()) as { id: string }
  return { id: json.id, email, password, stamp }
}

/** Login staff par API (email/password connus, non-ADMIN → pas de TOTP requis si non enrôlé). */
export async function loginStaffApi(browser: Browser, email: string, password: string) {
  const ctx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE })
  const res = await ctx.request.post('/api/auth/gestion/login', { data: { email, password } })
  return { status: res.status(), res, ctx }
}

/** Seed audit : N lignes d'audit directes en base (viewer + filtres + critical). */
export async function seedAuditRows(count: number) {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    const admin = await db.user.findUnique({ where: { email: ADMIN_E2E.email }, select: { id: true } })
    const rows = Array.from({ length: count }, (_, i) => ({
      actorId: admin?.id ?? null,
      actorRole: 'ADMIN',
      action: i % 10 === 0 ? 'SCOPE_VIOLATION' : i % 7 === 0 ? 'INVOICE_VOIDED' : 'LOGIN',
      entity: 'AuditSeed',
      entityId: `seed-${i}`,
      meta: JSON.stringify({ seed: true, idx: i }),
      createdAt: new Date(Date.now() - i * 60_000),
    }))
    await db.auditLog.createMany({ data: rows })
  } finally {
    await db.$disconnect()
  }
}

/** Seed données rapports : client + facture émise + paiement + expédition. */
export async function seedReportData() {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    const admin = await db.user.findUnique({ where: { email: ADMIN_E2E.email }, select: { id: true } })
    const actorId = admin?.id ?? undefined
    const stamp = Date.now().toString(36)
    const client = await db.client.create({ data: { name: `E2E Report Client ${stamp}`, status: 'ACTIVE' } })
    const inv = await db.invoice.create({
      data: {
        number: `FAC-2026-E${stamp.slice(-4)}1`,
        clientId: client.id,
        status: 'ISSUED',
        currency: 'USD',
        subtotal: 750,
        total: 750,
        issuedAt: new Date(),
        createdBy: actorId ?? 'e2e',
      },
    })
    await db.payment.create({
      data: { reference: `PAY-E${stamp.slice(-4)}1`, clientId: client.id, invoiceId: inv.id, amount: 750, currency: 'USD', method: 'M_PESA', paidAt: new Date(), status: 'COMPLETED', createdBy: actorId ?? 'e2e' },
    })
    await db.shipment.create({
      data: { number: `EXP-2026-E${stamp.slice(-4)}1`, trackingId: `TRK-E${stamp.slice(-4)}1`, clientId: client.id, origin: 'Dubaï', destination: 'Kinshasa', mode: 'AIR', status: 'IN_TRANSIT', carrier: 'DHL' },
    })
    return { clientId: client.id, invoiceId: inv.id }
  } finally {
    await db.$disconnect()
  }
}
