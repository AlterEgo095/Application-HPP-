/**
 * Phase 8G-1 (restauration FS) — E2E emails composés in-app.
 *
 * T1 : COMMERCIAL compose + confirme (2 étapes) → 200 ; le journal API ne
 *      contient JAMAIS de champ `body` (metadata only, §7 8G).
 * T2 : envoi avec pièce jointe PDF figée (facture ISSUÉE via API) → 200 + la
 *      row du journal porte les attachments sérialisés.
 * T3 : RBAC — OPERATIONS → 403 sur send/log ; COMMERCIAL → 403 sur retry
 *      (ADMIN uniquement).
 *
 * Contrainte : fixtures 100 % via API authentifiée (aucune écriture DB directe
 * pour les données métier). La SEULE écriture directe est le secret TOTP FIXE
 * du compte OPERATIONS (pattern helpers-p75/06 — stabilité de session).
 */
import { test, expect, type APIRequestContext, type Browser } from '@playwright/test'
import { generateSync } from 'otplib'

const OPERATIONS = { email: 'operations@hpph.net', password: 'HppOperations2026!' }
const OPERATIONS_TOTP_SECRET = 'OPSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const EMPTY_STATE = { cookies: [] as never[], origins: [] as never[] }

const STAMP = Date.now()
const SUBJECT_E2E = `E2E 8G1 composer ${STAMP}`

/** Secret TOTP fixe du compte OPERATIONS (pattern ensureCommercialTotpSecret). */
async function ensureOperationsTotpSecret() {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    await db.user.update({
      where: { email: OPERATIONS.email },
      data: { totpSecret: OPERATIONS_TOTP_SECRET, backupCodes: null },
    })
  } finally {
    await db.$disconnect()
  }
}

/** Login OPERATIONS par API — contexte isolé, TOTP déterministe (pattern 06). */
async function loginOperations(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3000', storageState: EMPTY_STATE })
  const res = await ctx.request.post('/api/auth/gestion/login', {
    data: { email: OPERATIONS.email, password: OPERATIONS.password, totpCode: generateSync({ secret: OPERATIONS_TOTP_SECRET }) },
  })
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; totpRequired?: boolean }
  if (!res.ok() || !body.ok) {
    // frontière de fenêtre TOTP (rare) : retry après 31 s
    await new Promise((r) => setTimeout(r, 31_000))
    const retry = await ctx.request.post('/api/auth/gestion/login', {
      data: { email: OPERATIONS.email, password: OPERATIONS.password, totpCode: generateSync({ secret: OPERATIONS_TOTP_SECRET }) },
    })
    if (!retry.ok()) throw new Error(`login OPERATIONS → ${retry.status()} ${await retry.text()}`)
  }
  return { request: ctx.request, ctx }
}

/** Vérifie la session COMMERCIAL du storageState global. */
async function authed(request: APIRequestContext) {
  const res = await request.get('/api/gestion/clients?limit=5')
  if (!res.ok()) throw new Error(`session API inactive: ${res.status()}`)
}

test.describe.serial('8G-1 emails composés', () => {
  let composerLogId = ''

  test('T1 COMMERCIAL compose + confirme → journal metadata only', async ({ page, request }) => {
    await authed(request)
    await page.goto('/gestion/emails')
    await expect(page.getByTestId('email-new')).toBeVisible({ timeout: 15000 })
    await page.getByTestId('email-new').click()

    // Étape 1 : formulaire (BottomSheet chargé lazy au premier ouvert)
    const to = page.getByTestId('composer-to')
    await expect(to).toBeVisible({ timeout: 15000 })
    await to.fill('client.e2e.8g@example.com')
    await page.getByTestId('composer-subject').fill(SUBJECT_E2E)
    await page.getByTestId('composer-body').fill('<p>Bonjour,</p><p>Email de test <strong>e2e</strong> 8G-1.</p>')
    // Étape 2 : confirmation obligatoire (jamais d'envoi automatique)
    await page.getByTestId('composer-confirm').click()
    await expect(page.getByTestId('composer-preview')).toBeVisible({ timeout: 15000 })
    const sendRes = page.waitForResponse(
      (r) => r.url().includes('/api/gestion/emails/send') && r.request().method() === 'POST',
    )
    await page.getByTestId('composer-send').click()
    const res = await sendRes
    expect(res.status()).toBe(200)
    const sent = (await res.json()) as { ok: boolean; id: string; status: string }
    expect(sent.ok).toBe(true)
    composerLogId = sent.id

    // Journal : la row existe + AUCUN champ body dans les items (metadata only)
    const log = await request.get(`/api/gestion/emails/log?limit=50`)
    expect(log.status()).toBe(200)
    const logJson = (await log.json()) as { items: Record<string, unknown>[]; total: number }
    const mine = logJson.items.find((i) => i.subject === SUBJECT_E2E)
    expect(mine).toBeTruthy()
    expect(mine?.id).toBe(sent.id)
    for (const item of logJson.items) expect('body' in item).toBe(false)
  })

  test('T2 envoi avec PJ facture ISSUÉE → attachments sérialisés dans le journal', async ({ request }) => {
    await authed(request)
    // Fixtures via API : client → facture DRAFT → émission (PDF figé, numéro FAC)
    const client = await request.post('/api/gestion/clients', {
      data: { name: `E2E 8G1 PJ Client ${STAMP}`, status: 'ACTIVE' },
    })
    expect(client.ok()).toBeTruthy()
    const clientId = ((await client.json()) as { id: string }).id
    const inv = await request.post('/api/gestion/invoices', {
      data: { clientId, currency: 'USD', lines: [{ description: 'Fret e2e 8G1', quantity: 1, unitPrice: 120 }] },
    })
    expect(inv.status()).toBe(201)
    const invoiceId = ((await inv.json()) as { invoice: { id: string } }).invoice.id
    const issue = await request.post(`/api/gestion/invoices/${invoiceId}/issue`)
    expect(issue.status()).toBe(200)

    // Envoi avec la PJ — dormant : la row reste PENDING, attachments conservés
    const subject = `E2E 8G1 PJ ${STAMP}`
    const send = await request.post('/api/gestion/emails/send', {
      data: {
        to: 'client.pj.8g@example.com',
        subject,
        body: '<p>Facture en pièce jointe.</p>',
        attachments: [{ invoiceId, name: 'Facture.pdf' }],
      },
    })
    expect(send.status()).toBe(200)
    const sendJson = (await send.json()) as { ok: boolean; id: string; status: string }
    expect(sendJson.ok).toBe(true)
    expect(['PENDING', 'SENT', 'FAILED']).toContain(sendJson.status)

    // Le journal porte les attachments (JSON) — sans jamais exposer le body
    const log = await request.get('/api/gestion/emails/log?to=client.pj.8g&limit=10')
    expect(log.status()).toBe(200)
    const logJson = (await log.json()) as { items: Record<string, unknown>[] }
    const mine = logJson.items.find((i) => i.subject === subject)
    expect(mine).toBeTruthy()
    const att = typeof mine?.attachments === 'string' ? JSON.parse(mine.attachments) : mine?.attachments
    expect(Array.isArray(att)).toBe(true)
    expect((att as { invoiceId?: string }[])[0]?.invoiceId).toBe(invoiceId)
  })

  test('T3 RBAC : OPERATIONS 403 sur send/log · COMMERCIAL 403 sur retry', async ({ browser, request }) => {
    await ensureOperationsTotpSecret()
    await authed(request)

    const ops = await loginOperations(browser)
    try {
      const sendOps = await ops.request.post('/api/gestion/emails/send', {
        data: { to: 'ops@example.com', subject: 'Interdit', body: '<p>x</p>' },
      })
      expect(sendOps.status()).toBe(403)
      const logOps = await ops.request.get('/api/gestion/emails/log')
      expect(logOps.status()).toBe(403)
    } finally {
      await ops.ctx.close()
    }

    // COMMERCIAL (storageState global) : retry réservé ADMIN → 403
    const retry = await request.post(`/api/gestion/emails/${composerLogId || 'id-inconnu'}/retry`)
    expect(retry.status()).toBe(403)
  })
})
