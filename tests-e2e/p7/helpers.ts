/**
 * Helpers Playwright Phases 3/4/5/6.5 — sessions API centralisées (rate limit
 * login 5/min/IP respecté : 1 login max par rôle, storageState caché sur disque
 * + cache mémoire module-scope, X-Forwarded-For distinct par session), accès
 * Prisma direct à la DB dev pour setup/verification/cleanup, et forgeron
 * WebAuthn (attestations/assertions ES256 réelles contre RP hpph.net).
 *
 * Toutes les données créées sont préfixées P7TEST- et nettoyées via P7Cleaner.
 */
import { type APIRequestContext, type BrowserContext, type Browser } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { mkdirSync, readFileSync, existsSync, unlinkSync, rmSync } from 'fs'
import path from 'path'
import { generateSync } from 'otplib'

export const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
export const DB_URL = 'file:/home/z/my-project/db/custom.db'
const AUTH_DIR = path.join(__dirname, '..', '.auth')

export const STAFF_EMAIL = 'commercial@hpph.net'
export const STAFF_PASSWORD = 'HppCommercial2026!'
export const CLIENT_A = { email: 'demo.client@hpph.net', password: 'HppDemo2026!' }
export const ADMIN_EMAIL = 'p7test-admin@hpph.net'
export const ADMIN_PASSWORD = 'HppP7Admin2026!'
const ADMIN_TOTP_SECRET = 'YGO336Y4IC4U3VVWBICJBXCKTGIKTCHQ' // base32 valide, dev-only

process.env.DATABASE_URL = DB_URL // pour les imports de modules app (@/lib/db)

let _prisma: PrismaClient | null = null
export function prisma(): PrismaClient {
  if (!_prisma) _prisma = new PrismaClient({ datasourceUrl: DB_URL })
  return _prisma
}

/** Lignes standard P7 : total 1000 USD (2 × 500), sans TVA. */
export const LINES_1000 = [{ description: 'P7TEST — Fret maritime Casablanca→Matadi', quantity: 2, unitPrice: 500 }]
export const LINES_500 = [{ description: 'P7TEST — Manutention portuaire', quantity: 1, unitPrice: 500 }]

// ---------------------------------------------------------------------------
// Sessions (cache mémoire + storageState disque — jamais plus d'un login/min/role)
// ---------------------------------------------------------------------------

export type P7Role = 'staff' | 'admin' | 'clientA' | 'clientB'

export interface P7Session {
  role: P7Role
  ctx: BrowserContext
  request: APIRequestContext
  userId: string
  clientId?: string
}

interface SessionCreds {
  loginPath: string
  email: string
  password: string
  totp?: boolean
  probePath: string
}

/** IP factice fraîche par tentative de login : les compteurs auth-login sont
 * 5/min/IP en mémoire (fenêtre glissante 60 s) — une IP fixe par rôle sature
 * dès la 2e run back-to-back (retries inclus). Identité = credentials, pas IP. */
let xffCounter = 0
function freshLoginXff(): string {
  xffCounter += 1
  const run = Math.floor(Math.random() * 180) + 20
  return `10.${run}.${Math.floor(xffCounter / 200) + 1}.${(xffCounter % 200) + 2}`
}

const CREDS: Record<P7Role, SessionCreds> = {
  staff: { loginPath: '/api/auth/gestion/login', email: STAFF_EMAIL, password: STAFF_PASSWORD, totp: true, probePath: '/api/gestion/clients?limit=1' },
  admin: { loginPath: '/api/auth/gestion/login', email: ADMIN_EMAIL, password: ADMIN_PASSWORD, totp: true, probePath: '/api/gestion/clients?limit=1' },
  clientA: { loginPath: '/api/auth/portail/login', email: CLIENT_A.email, password: CLIENT_A.password, probePath: '/api/portail/me' },
  clientB: { loginPath: '/api/auth/portail/login', email: 'p7test-client-b@hpph.net', password: 'HppClientB2026!', probePath: '/api/portail/me' },
}

const sessionCache = new Map<P7Role, P7Session>()

function statePath(role: P7Role): string {
  return path.join(AUTH_DIR, `p7-${role}.json`)
}

/** TOTP courant (otplib v13) — re-généré à chaque appel (fenêtre de 30 s). */
function totpNow(secret: string): string {
  return generateSync({ secret })
}

/** Admin de test : upsert déterministe (mot de passe + secret TOTP connus). */
async function ensureAdminUser(): Promise<void> {
  const db = prisma()
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10)
  await db.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: { passwordHash, totpSecret: ADMIN_TOTP_SECRET, isActive: true, role: 'ADMIN' },
    create: { email: ADMIN_EMAIL, passwordHash, name: 'P7TEST Admin', role: 'ADMIN', totpSecret: ADMIN_TOTP_SECRET, isActive: true },
  })
}

async function staffTotpSecret(email: string): Promise<string> {
  const db = prisma()
  let user = await db.user.findUnique({ where: { email }, select: { totpSecret: true } })
  if (!user?.totpSecret) {
    // Enrôlement déclenché par le serveur à la 1re connexion (secret persisté en DB)
    const browser = await (await import('@playwright/test')).chromium.launch()
    const ctx = await browser.newContext({ baseURL: BASE })
    await ctx.request.post('/api/auth/gestion/login', {
      headers: { 'x-forwarded-for': freshLoginXff() },
      data: { email, password: STAFF_PASSWORD },
    })
    await browser.close()
    user = await db.user.findUnique({ where: { email }, select: { totpSecret: true } })
  }
  if (!user?.totpSecret) throw new Error(`secret TOTP introuvable pour ${email}`)
  return user.totpSecret
}

async function loginRole(browser: Browser, role: P7Role): Promise<{ ctx: BrowserContext; userId: string; clientId?: string }> {
  const c = CREDS[role]
  if (role === 'admin') await ensureAdminUser()
  const ctx = await browser.newContext({ baseURL: BASE, locale: 'fr-FR' })
  let lastStatus = 0
  for (let attempt = 0; attempt < 3; attempt++) {
    const data: Record<string, string> = { email: c.email, password: c.password }
    if (c.totp) data.totpCode = totpNow(await staffTotpSecret(c.email))
    const res = await ctx.request.post(c.loginPath, { headers: { 'x-forwarded-for': freshLoginXff() }, data })
    lastStatus = res.status()
    if (res.ok()) break
    // TOTP fenêtre limite : on régénère le code et on retente
    await new Promise((r) => setTimeout(r, 500))
  }
  if (lastStatus !== 200) {
    await ctx.close()
    throw new Error(`login ${role} (${c.email}) → ${lastStatus}`)
  }
  await ctx.storageState({ path: statePath(role) })
  const db = prisma()
  const user = await db.user.findUnique({ where: { email: c.email.toLowerCase() }, select: { id: true, clientId: true } })
  if (!user) throw new Error(`user ${c.email} introuvable en DB après login`)
  return { ctx, userId: user.id, clientId: user.clientId ?? undefined }
}

/**
 * Client B (portail) — compte de test résilient :
 * 1) login avec les creds connues, 2) sinon register + approbation staff puis login.
 */
async function ensureClientB(browser: Browser, staff: P7Session): Promise<void> {
  const db = prisma()
  const existing = await db.user.findUnique({ where: { email: CREDS.clientB.email }, select: { id: true, clientId: true } })
  if (existing) return
  const stamp = Date.now().toString(36)
  const email = CREDS.clientB.email
  const password = CREDS.clientB.password
  const regCtx = await browser.newContext({ baseURL: BASE })
  const reg = await regCtx.request.post('/api/auth/register', {
    headers: { 'x-forwarded-for': freshLoginXff() },
    data: { name: 'P7TEST Client B', email, password, phone: `+24399001${stamp.slice(-4)}` },
  })
  await regCtx.close()
  if (!reg.ok() && reg.status() !== 409) throw new Error(`register client B → ${reg.status()} ${await reg.text()}`)
  const find = await staff.request.get(`/api/gestion/clients?status=PENDING&search=${encodeURIComponent(email)}`)
  const body = (await find.json()) as { clients?: { id: string; email?: string }[]; items?: { id: string; email?: string }[] }
  const pending = [...(body.clients ?? []), ...(body.items ?? [])].find((x) => x.email?.toLowerCase() === email.toLowerCase())
  if (!pending) throw new Error(`client B PENDING introuvable (${email})`)
  const approve = await staff.request.patch(`/api/gestion/clients/${pending.id}`, { data: { status: 'ACTIVE' } })
  if (!approve.ok()) throw new Error(`approbation client B → ${approve.status()}`)
}

/** Session rôle avec cache + revalidation (401 → re-login transparent). */
export async function p7Session(browser: Browser, role: P7Role): Promise<P7Session> {
  const cached = sessionCache.get(role)
  if (cached) {
    const probe = await cached.request.get(CREDS[role].probePath)
    if (probe.status() === 200) return cached
    await cached.ctx.close().catch(() => undefined)
    sessionCache.delete(role)
  }
  mkdirSync(AUTH_DIR, { recursive: true })
  // 1) tente le storageState disque
  if (existsSync(statePath(role))) {
    const ctx = await browser.newContext({ baseURL: BASE, locale: 'fr-FR', storageState: statePath(role) })
    const probe = await ctx.request.get(CREDS[role].probePath)
    if (probe.ok()) {
      const db = prisma()
      const user = await db.user.findUnique({ where: { email: CREDS[role].email.toLowerCase() }, select: { id: true, clientId: true } })
      const s: P7Session = { role, ctx, request: ctx.request, userId: user?.id ?? '', clientId: user?.clientId ?? undefined }
      sessionCache.set(role, s)
      return s
    }
    await ctx.close().catch(() => undefined)
  }
  // 2) login frais (client B peut nécessiter register + approbation staff)
  if (role === 'clientB') {
    const db = prisma()
    const exists = await db.user.findUnique({ where: { email: CREDS.clientB.email }, select: { id: true } })
    if (!exists) {
      const staff = await p7Session(browser, 'staff')
      await ensureClientB(browser, staff)
    }
  }
  const { ctx, userId, clientId } = await loginRole(browser, role)
  const s: P7Session = { role, ctx, request: ctx.request, userId, clientId }
  sessionCache.set(role, s)
  return s
}

/** Ferme toutes les sessions cachées (à appeler en afterAll). */
export async function p7CloseSessions(): Promise<void> {
  for (const s of sessionCache.values()) await s.ctx.close().catch(() => undefined)
  sessionCache.clear()
}

// ---------------------------------------------------------------------------
// Fabriques de données (via API staff / portail)
// ---------------------------------------------------------------------------

let stampCounter = 0
export function p7Stamp(prefix = 'P7TEST'): string {
  return `${prefix}-${Date.now().toString(36)}-${(stampCounter++).toString(36)}`
}

/** Crée un client CRM (sans compte portail) — 201 attendu. */
export async function p7CreateClient(request: APIRequestContext, name: string): Promise<{ id: string; email: string | null }> {
  const stamp = p7Stamp()
  const res = await request.post('/api/gestion/clients', {
    data: { name: `${name} ${stamp}`, email: `${stamp.toLowerCase()}@test.hpph.net`, phone: `+243990${Math.floor(Math.random() * 900000 + 100000)}`, city: 'Kinshasa' },
  })
  if (!res.ok()) throw new Error(`création client → ${res.status()} ${await res.text()}`)
  const body = (await res.json()) as { client?: { id: string; email?: string | null }; id?: string }
  const client = body.client ?? body
  return { id: client.id, email: (client as { email?: string | null }).email ?? null }
}

export interface QuoteRef { id: string; number: string; total: number }

export async function p7CreateQuote(request: APIRequestContext, clientId: string, lines = LINES_500): Promise<QuoteRef> {
  const res = await request.post('/api/gestion/quotes', { data: { clientId, lines, notesInternal: 'P7TEST e2e' } })
  if (!res.ok()) throw new Error(`création devis → ${res.status()} ${await res.text()}`)
  const { quote } = (await res.json()) as { quote: QuoteRef }
  return quote
}

export async function p7SendQuote(request: APIRequestContext, id: string): Promise<void> {
  const res = await request.post(`/api/gestion/quotes/${id}/send`)
  if (!res.ok()) throw new Error(`envoi devis → ${res.status()} ${await res.text()}`)
}

export interface InvoiceRef {
  id: string
  number: string | null
  draftRef: string
  total: number
  amountPaid: number
  status: string
  voidPdfPath?: string | null
}

export async function p7CreateInvoice(
  request: APIRequestContext,
  clientId: string,
  opts: { lines?: { description: string; quantity: number; unitPrice: number }[]; dueAt?: string; orderId?: string; currency?: string; exchangeRate?: number } = {},
): Promise<InvoiceRef> {
  const res = await request.post('/api/gestion/invoices', {
    data: {
      clientId, lines: opts.lines ?? LINES_1000, currency: opts.currency ?? 'USD',
      ...(opts.exchangeRate ? { exchangeRate: opts.exchangeRate } : {}),
      ...(opts.dueAt ? { dueAt: opts.dueAt } : {}), ...(opts.orderId ? { orderId: opts.orderId } : {}),
    },
  })
  if (!res.ok()) throw new Error(`création facture → ${res.status()} ${await res.text()}`)
  const { invoice } = (await res.json()) as { invoice: InvoiceRef }
  return invoice
}

export async function p7IssueInvoice(request: APIRequestContext, id: string): Promise<InvoiceRef> {
  const res = await request.post(`/api/gestion/invoices/${id}/issue`)
  if (!res.ok()) throw new Error(`émission facture → ${res.status()} ${await res.text()}`)
  const { invoice } = (await res.json()) as { invoice: InvoiceRef }
  return invoice
}

export interface PaymentRef { id: string; reference: string; amount: number; status: string }

export async function p7CreatePayment(request: APIRequestContext, clientId: string, invoiceId: string, amount: number, opts: { currency?: string; method?: string } = {}): Promise<PaymentRef> {
  const res = await request.post('/api/gestion/payments', {
    data: {
      clientId, invoiceId, amount, currency: opts.currency ?? 'USD',
      method: opts.method ?? 'VIREMENT', externalRef: `P7TEST-${Date.now().toString(36)}`,
    },
  })
  if (!res.ok()) throw new Error(`création paiement → ${res.status()} ${await res.text()}`)
  const { payment } = (await res.json()) as { payment: PaymentRef }
  return payment
}

export interface ShipmentRef { id: string; number: string; trackingId: string; status: string }

export async function p7CreateShipment(request: APIRequestContext, clientId: string, opts: { origin?: string; destination?: string; mode?: string } = {}): Promise<ShipmentRef> {
  const res = await request.post('/api/gestion/shipments', {
    data: {
      clientId,
      origin: opts.origin ?? 'Guangzhou, Chine',
      destination: opts.destination ?? 'Kinshasa, RDC',
      mode: opts.mode ?? 'SEA',
      description: 'P7TEST — expédition e2e',
    },
  })
  if (!res.ok()) throw new Error(`création expédition → ${res.status()} ${await res.text()}`)
  const { shipment } = (await res.json()) as { shipment: ShipmentRef }
  return shipment
}

// ---------------------------------------------------------------------------
// Cleanup ordonné (FK-safe) — deleteMany sur IDs trackés uniquement
// ---------------------------------------------------------------------------

export class P7Cleaner {
  private payments: string[] = []
  private invoices: string[] = []
  private orders: string[] = []
  private quotes: string[] = []
  private documents: string[] = []
  private shipments: string[] = []
  private claims: string[] = []
  private threads: string[] = []
  private clients: string[] = [] // clients P7TEST sans compte (supprimables)
  private users: string[] = [] // comptes jetables (user + client + refresh)
  private quoteRequests: string[] = [] // demandes pipeline créées par les specs
  private webAuthnCreds: string[] = [] // credentials enrôlés par les specs
  private startedAt = new Date()

  addPayment(id: string) { this.payments.push(id) }
  addInvoice(id: string) { this.invoices.push(id) }
  addOrder(id: string) { this.orders.push(id) }
  addQuote(id: string) { this.quotes.push(id) }
  addDocument(id: string) { this.documents.push(id) }
  addShipment(id: string) { this.shipments.push(id) }
  addClaim(id: string) { this.claims.push(id) }
  addThread(id: string) { this.threads.push(id) }
  /** Demande pipeline (QuoteRequest) créée par une spec (swipe P4-3…). */
  addQuoteRequest(id: string) { this.quoteRequests.push(id) }
  /** Credential WebAuthn enrôlé par une spec (purge après assertions). */
  addWebAuthnCredential(id: string) { this.webAuthnCreds.push(id) }
  /** Client CRM jetable (créé via /api/gestion/clients — aucun User lié). */
  addClient(id: string) { this.clients.push(id) }
  /** Compte portail jetable : supprime User + Client + tokens + creds. */
  addUserWithClient(userId: string) { this.users.push(userId) }

  /** Racines disque (mêmes valeurs que src/lib/hpp-storage.ts en dev). */
  private static uploadDir(p: string): string {
    return path.resolve(process.env.HPP_UPLOAD_DIR ?? '/home/z/my-project/uploads', p)
  }
  private static invoiceDir(p: string): string {
    return path.resolve(process.env.HPP_INVOICE_DIR ?? '/home/z/my-project/invoices', p)
  }

  async flush(): Promise<void> {
    const db = prisma()
    const inIds = (ids: string[]) => ({ in: ids })
    try {
      // Fichiers disque des artifacts trackés (pas d'orphelins dans uploads/)
      if (this.documents.length) {
        const docs = await db.document.findMany({ where: { id: inIds(this.documents) }, select: { path: true } })
        for (const d of docs) if (d.path) { try { unlinkSync(P7Cleaner.uploadDir(d.path)) } catch { /* déjà absent */ } }
      }
      if (this.quotes.length) {
        const qs = await db.quote.findMany({ where: { id: inIds(this.quotes) }, select: { pdfPath: true } })
        for (const q of qs) if (q.pdfPath) { try { unlinkSync(P7Cleaner.uploadDir(q.pdfPath)) } catch { /* déjà absent */ } }
      }
      if (this.invoices.length) {
        const invs = await db.invoice.findMany({ where: { id: inIds(this.invoices) }, select: { pdfPath: true, voidPdfPath: true } })
        for (const i of invs) {
          for (const p of [i.pdfPath, i.voidPdfPath]) {
            if (p) { try { unlinkSync(P7Cleaner.invoiceDir(p)) } catch { /* déjà absent */ } }
          }
        }
      }
      if (this.webAuthnCreds.length) await db.webAuthnCredential.deleteMany({ where: { id: inIds(this.webAuthnCreds) } })
      if (this.documents.length) await db.document.deleteMany({ where: { id: inIds(this.documents) } })
      if (this.threads.length) await db.message.deleteMany({ where: { threadId: inIds(this.threads) } })
      if (this.threads.length) await db.messageThread.deleteMany({ where: { id: inIds(this.threads) } })
      if (this.payments.length) await db.payment.deleteMany({ where: { id: inIds(this.payments) } })
      if (this.invoices.length) await db.invoice.deleteMany({ where: { id: inIds(this.invoices) } })
      if (this.orders.length) await db.order.deleteMany({ where: { id: inIds(this.orders) } })
      if (this.claims.length) await db.claim.deleteMany({ where: { id: inIds(this.claims) } })
      if (this.shipments.length) {
        await db.shipmentEvent.deleteMany({ where: { shipmentId: inIds(this.shipments) } })
        await db.shipment.deleteMany({ where: { id: inIds(this.shipments) } })
      }
      if (this.quotes.length) await db.quote.deleteMany({ where: { id: inIds(this.quotes) } })
      if (this.quoteRequests.length) await db.quoteRequest.deleteMany({ where: { id: inIds(this.quoteRequests) } })
      if (this.users.length) await P7Cleaner.purgeUsers(this.users, db)
      if (this.clients.length) {
        await db.notification.deleteMany({ where: { clientId: { in: this.clients } } })
        await db.client.deleteMany({ where: { id: { in: this.clients } } })
        for (const cid of this.clients) { try { rmSync(P7Cleaner.uploadDir(cid), { recursive: true, force: true }) } catch { /* déjà absent */ } }
      }
    } finally {
      this.payments = []; this.invoices = []; this.orders = []; this.quotes = []
      this.documents = []; this.shipments = []; this.claims = []; this.threads = []
      this.clients = []; this.users = []; this.quoteRequests = []; this.webAuthnCreds = []
    }
  }

  /** Purge FK-safe d'un lot d'users portail (+ leur Client et leurs artifacts). */
  private static async purgeUsers(userIds: string[], db: PrismaClient): Promise<void> {
    const users = await db.user.findMany({ where: { id: { in: userIds } }, select: { clientId: true } })
    const clientIds = users.map((u) => u.clientId).filter((x): x is string => !!x)
    await db.webAuthnCredential.deleteMany({ where: { userId: { in: userIds } } })
    await db.webAuthnChallenge.deleteMany({ where: { userId: { in: userIds } } })
    await db.pushSubscription.deleteMany({ where: { userId: { in: userIds } } })
    await db.refreshToken.deleteMany({ where: { userId: { in: userIds } } })
    await db.notification.deleteMany({ where: { userId: { in: userIds } } })
    await db.user.deleteMany({ where: { id: { in: userIds } } })
    if (clientIds.length) {
      const threads = await db.messageThread.findMany({ where: { clientId: { in: clientIds } }, select: { id: true } })
      if (threads.length) {
        await db.message.deleteMany({ where: { threadId: { in: threads.map((t) => t.id) } } })
        await db.messageThread.deleteMany({ where: { id: { in: threads.map((t) => t.id) } } })
      }
      await db.notification.deleteMany({ where: { clientId: { in: clientIds } } })
      await db.client.deleteMany({ where: { id: { in: clientIds } } })
      for (const cid of clientIds) { try { rmSync(P7Cleaner.uploadDir(cid), { recursive: true, force: true }) } catch { /* déjà absent */ } }
    }
  }

  /**
   * Auto-réparation inter-runs : supprime les artifacts P7TEST qui ont pu fuiter
   * lors d'un run antérieur interrompu/retry (user portail p7test-* hors comptes
   * persistants client-b/admin, QuoteRequest pipeline, credentials WebAuthn du
   * client démo antérieurs à ce run). Appelé en tête des suites concernées.
   */
  static async sweepTestArtifacts(): Promise<{ users: number; quoteRequests: number; webAuthn: number }> {
    const db = prisma()
    const staleUsers = await db.user.findMany({
      where: {
        email: { startsWith: 'p7test-' },
        NOT: [{ email: CREDS.clientB.email }, { email: ADMIN_EMAIL }],
      },
      select: { id: true },
    })
    if (staleUsers.length) await P7Cleaner.purgeUsers(staleUsers.map((u) => u.id), db)
    const qr = await db.quoteRequest.deleteMany({
      where: { OR: [{ name: { contains: 'P7TEST' } }, { email: { startsWith: 'p7swipe-' } }, { email: { startsWith: 'p7test-' } }] },
    })
    const demo = await db.user.findUnique({ where: { email: CLIENT_A.email }, select: { id: true } })
    let wa = 0
    if (demo) {
      const r = await db.webAuthnCredential.deleteMany({
        where: { userId: demo.id, createdAt: { lt: new Date(Date.now() - 2 * 3600_000) } }, // accumulés par les runs précédents
      })
      wa = r.count
    }
    return { users: staleUsers.length, quoteRequests: qr.count, webAuthn: wa }
  }

  /** Notifications serveur créées pour les clients suivis depuis le début du run. */
  async flushNotificationsFor(clientIds: string[]): Promise<void> {
    if (!clientIds.length) return
    await prisma().notification.deleteMany({ where: { clientId: { in: clientIds }, createdAt: { gte: this.startedAt } } })
  }
}

// ---------------------------------------------------------------------------
// Forgeron WebAuthn — attestation fmt:'none' + assertions ES256 réelles.
// RP cible = hpph.net / origin https://hpph.net (valeurs serveur par défaut).
// ---------------------------------------------------------------------------

import type { KeyObject } from 'crypto'
import { createHash, createSign, generateKeyPairSync, randomBytes, createECDH } from 'crypto'

export const RP_ID = 'hpph.net'
export const RP_ORIGIN = 'https://hpph.net'

export interface ForgedKey {
  privateKey: KeyObject
  credentialIdB64url: string
  cosePublicKey: Buffer
}

/** CBOR minimal (uint, négatif, bytes, text, map, array) — suffisant pour COSE/authData. */
export function cborEncode(value: unknown): Buffer {
  const out: number[] = []
  const push = (...b: number[]) => out.push(...b)
  const head = (major: number, n: number) => {
    const m = major << 5
    if (n < 24) push(m | n)
    else if (n < 0x100) push(m | 24, n)
    else if (n < 0x10000) push(m | 25, n >> 8, n & 0xff)
    else push(m | 26, (n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff)
  }
  const enc = (v: unknown): void => {
    if (typeof v === 'number') {
      if (v >= 0) head(0, v)
      else head(1, -v - 1)
    } else if (Buffer.isBuffer(v)) {
      head(2, v.length); push(...v)
    } else if (typeof v === 'string') {
      const b = Buffer.from(v, 'utf8'); head(3, b.length); push(...b)
    } else if (Array.isArray(v)) {
      head(4, v.length); v.forEach(enc)
    } else if (v instanceof Map) {
      head(5, v.size)
      for (const [k, val] of v) { enc(k); enc(val) }
    } else throw new Error(`CBOR: type non supporté ${typeof v}`)
  }
  enc(value)
  return Buffer.from(out)
}

/** Clé publique COSE EC2 (P-256 / ES256) depuis la clé brute 0x04||X||Y. */
function coseFromRaw(raw: Buffer): Buffer {
  const x = raw.subarray(1, 33)
  const y = raw.subarray(33, 65)
  return cborEncode(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, x], [-3, y]]))
}

/** Génère une paire de clés + un credentialId neufs (équivalent authenticator). */
export function newAuthenticator(): ForgedKey {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const der = publicKey.export({ format: 'der', type: 'spki' }) as Buffer
  // SPKI EC P-256 : la clé non compressée 0x04… occupe les 65 derniers octets
  const uncompressed = der.subarray(der.length - 65)
  const credentialId = randomBytes(32)
  return { privateKey, credentialIdB64url: credentialId.toString('base64url'), cosePublicKey: coseFromRaw(uncompressed) }
}

function authDataBase(signCount: number, flags = 0x05): Buffer {
  const rpIdHash = createHash('sha256').update(RP_ID).digest()
  const buf = Buffer.alloc(37)
  rpIdHash.copy(buf, 0)
  buf[32] = flags // UP(0x01) | UV(0x04) [| AT 0x40]
  buf.writeUInt32BE(signCount, 33)
  return buf
}

function clientDataJson(type: 'webauthn.create' | 'webauthn.get', challenge: string): Buffer {
  return Buffer.from(JSON.stringify({ type, challenge, origin: RP_ORIGIN, crossOrigin: false }), 'utf8')
}

const b64u = (b: Buffer) => b.toString('base64url')

/** Attestation d'enrôlement (fmt 'none', UV requise) — vérifiable par @simplewebauthn/server. */
export function forgeRegistration(key: ForgedKey, challenge: string) {
  const clientDataJSON = clientDataJson('webauthn.create', challenge)
  const credentialId = Buffer.from(key.credentialIdB64url, 'base64url')
  const credLen = Buffer.alloc(2)
  credLen.writeUInt16BE(credentialId.length)
  const authData = Buffer.concat([
    authDataBase(0, 0x45), // UP|UV|AT
    Buffer.alloc(16), // aaguid
    credLen,
    credentialId,
    key.cosePublicKey,
  ])
  const attestationObject = cborEncode(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))
  return {
    id: key.credentialIdB64url,
    rawId: key.credentialIdB64url,
    type: 'public-key' as const,
    response: { clientDataJSON: b64u(clientDataJSON), attestationObject: b64u(attestationObject) },
    clientExtensionResults: {},
    authenticatorAttachment: 'platform',
  }
}

/** Assertion de login signée (authenticatorData || SHA256(clientDataJSON)). */
export function forgeAssertion(key: ForgedKey, challenge: string, signCount: number) {
  const clientDataJSON = clientDataJson('webauthn.get', challenge)
  const authData = authDataBase(signCount)
  const signed = Buffer.concat([authData, createHash('sha256').update(clientDataJSON).digest()])
  const signature = createSign('SHA256').update(signed).sign(key.privateKey) // DER
  return {
    id: key.credentialIdB64url,
    rawId: key.credentialIdB64url,
    type: 'public-key' as const,
    response: { clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authData), signature: b64u(signature) },
    clientExtensionResults: {},
  }
}

// ---------------------------------------------------------------------------
// Souscription Web Push factice (clés P-256 valides pour le chiffrement réel)
// ---------------------------------------------------------------------------

export function fakePushKeys(): { p256dh: string; auth: string } {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  return { p256dh: ecdh.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') }
}

export const PUSH_TLS_KEY_PEM = readFileSync(path.join(__dirname, 'push-fixtures', 'p7key.pem'), 'utf8')
export const PUSH_TLS_CERT_PEM = readFileSync(path.join(__dirname, 'push-fixtures', 'p7cert.pem'), 'utf8')
