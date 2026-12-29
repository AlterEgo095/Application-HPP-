/**
 * Phase 8C — scénarios critiques messagerie en masse (5 scénarios §8C-2).
 * 1. ADMIN envoie ALL_CLIENTS (wizard UI complet + réception DB)
 * 2. TAG : comptage exact sur clients tagués (UI jusqu'à la preview)
 * 3. COMMERCIAL autorisé sur les endpoints bulk (API)
 * 4. OPERATIONS → 403 sur /api/gestion/messages-bulk/* (RBAC strict)
 * 5. Le client reçoit la notification (portail, isolation clientId)
 *
 * Budget rate-limit D-P8C-5 (5/min/user) : ADMIN consomme 3 (S1 preview+send, S2 preview),
 * COMMERCIAL 3 (S3 preview, S5 preview+send) — marge avant le seuil.
 */
import { test, expect, type APIRequestContext } from '@playwright/test'
import { generateSync } from 'otplib'
import { ensureAdminUser, loginAdmin, adminCreateStaff, EMPTY_STATE, COMMERCIAL_TOTP_SECRET, BASE } from './helpers-p75'

/** Login COMMERCIAL avec TOTP (le compte historique a un secret fixe posé par ensureAdminUser). */
async function loginCommercial(browser: import('@playwright/test').Browser): Promise<{ request: APIRequestContext; ctx: Awaited<ReturnType<import('@playwright/test').Browser['newContext']>> }> {
  const ctx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE })
  const res = await ctx.request.post('/api/auth/gestion/login', {
    data: { email: 'commercial@hpph.net', password: 'HppCommercial2026!', totpCode: generateSync({ secret: COMMERCIAL_TOTP_SECRET }) },
  })
  if (!res.ok()) throw new Error(`login COMMERCIAL → ${res.status()} ${await res.text()}`)
  return { request: ctx.request, ctx }
}

const MASS_TITLE = `E2E masse ${Date.now().toString(36)}`

async function seedMassClient(tag?: string) {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    const stamp = Date.now().toString(36)
    const client = await db.client.create({ data: { name: `E2E Mass Client ${stamp}`, status: 'ACTIVE', email: `mass-${stamp}@test.hpp` } })
    if (tag) {
      const admin = await db.user.findUnique({ where: { email: 'admin-e2e@hpph.net' }, select: { id: true } })
      await db.clientTag.create({ data: { clientId: client.id, tag, createdBy: admin?.id ?? 'e2e' } })
    }
    return { id: client.id, name: client.name }
  } finally {
    await db.$disconnect()
  }
}

async function seedClientUser(clientId: string) {
  const { PrismaClient } = await import('@prisma/client')
  const bcrypt = (await import('bcryptjs')).default
  const db = new PrismaClient()
  try {
    const email = `portal-${clientId.slice(-8)}@test.hpp`
    const hash = await bcrypt.hash('HppPortal2026!', 10)
    await db.user.upsert({
      where: { email },
      update: { passwordHash: hash, isActive: true, clientId },
      create: { email, passwordHash: hash, name: 'Portal Test', role: 'CLIENT', clientId },
    })
    return { email, password: 'HppPortal2026!' }
  } finally {
    await db.$disconnect()
  }
}

async function massNotificationCount(clientId: string): Promise<number> {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    return await db.notification.count({ where: { clientId, type: 'MASS_MESSAGE' } })
  } finally {
    await db.$disconnect()
  }
}

async function bulkPreview(request: APIRequestContext, body: Record<string, unknown>): Promise<number> {
  const res = await request.post('/api/gestion/messages-bulk/preview', { data: body })
  expect(res.status()).toBe(200)
  const json = (await res.json()) as { ok: boolean; preview: { total: number } }
  expect(json.ok).toBe(true)
  return json.preview.total
}

test.describe('Phase 8C — messages en masse', () => {
  test.beforeAll(async () => {
    await ensureAdminUser()
  })

  test('S1 — ADMIN envoie ALL_CLIENTS via le wizard (UI) → notification créée', async ({ browser }) => {
    const { id: clientId } = await seedMassClient()
    const before = await massNotificationCount(clientId)
    expect(before).toBe(0)

    const { page } = await loginAdmin(browser)
    await page.goto('/gestion/messages-bulk/new')

    // Étape 1 : catégorie
    await expect(page.getByTestId('mm-step-1')).toHaveAttribute('aria-current', 'step')
    await page.getByTestId('mm-cat-ANNOUNCEMENT').click()
    await page.getByTestId('mm-next').click()

    // Étape 2 : contenu
    await page.getByTestId('mm-title').fill(MASS_TITLE)
    await page.getByTestId('mm-content').fill('Message groupé de test E2E Phase 8C.')
    await page.getByTestId('mm-next').click()

    // Étape 3 : cible ALL_CLIENTS + comptage live
    await page.getByTestId('mm-target-ALL_CLIENTS').click()
    await expect(page.getByTestId('mm-live-count')).not.toContainText('—', { timeout: 15000 })
    await page.getByTestId('mm-next').click()

    // Étape 4 : preview obligatoire (count + sample)
    await expect(page.getByTestId('mm-preview-count')).toBeVisible({ timeout: 15000 })
    const previewCount = Number(await page.getByTestId('mm-preview-count').textContent())
    expect(previewCount).toBeGreaterThan(0)
    await expect(page.getByTestId('mm-preview-sample').locator('li').first()).toBeVisible()

    // Confirmation avec saisie du count (garde-fou anti-clic-hasardeux)
    await page.getByTestId('mm-open-confirm').click()
    const confirmCount = await page.getByTestId('mm-confirm-count').textContent()
    await page.getByTestId('mm-confirm-type').fill(confirmCount ?? '')
    await page.getByTestId('mm-confirm-send').click()

    // Retour liste avec la nouvelle ligne
    await expect(page).toHaveURL(/\/gestion\/messages-bulk$/, { timeout: 20000 })
    await expect(page.getByTestId('mm-row').filter({ hasText: MASS_TITLE }).first()).toBeVisible({ timeout: 15000 })

    // Réception DB : le client seedé a reçu la notification IN_APP
    await expect.poll(() => massNotificationCount(clientId), { timeout: 15000 }).toBeGreaterThan(0)
  })

  test('S2 — TAG : la preview compte exactement les clients tagués (UI)', async ({ browser }) => {
    const tag = `E2E-TAG-${Date.now().toString(36)}`
    const { id: taggedClientId } = await seedMassClient(tag)
    const { id: otherClientId } = await seedMassClient()

    const { page } = await loginAdmin(browser)
    await page.goto('/gestion/messages-bulk/new')

    await page.getByTestId('mm-cat-INFO').click()
    await page.getByTestId('mm-next').click()
    await page.getByTestId('mm-title').fill(`Tag ciblé ${tag}`)
    await page.getByTestId('mm-content').fill('Uniquement les clients VIP de test.')
    await page.getByTestId('mm-next').click()

    await page.getByTestId('mm-target-TAG').click()
    await page.getByTestId('mm-target-tag').selectOption(tag)
    await expect(page.getByTestId('mm-live-count')).toContainText('1', { timeout: 15000 })

    await page.getByTestId('mm-next').click()
    await expect(page.getByTestId('mm-preview-count')).toHaveText('1', { timeout: 15000 })
    await expect(page.getByTestId('mm-preview-sample')).toContainText('E2E Mass Client')

    // Aucun envoi à ce stade : rien côté DB pour les 2 clients
    expect(await massNotificationCount(taggedClientId)).toBe(0)
    expect(await massNotificationCount(otherClientId)).toBe(0)
  })

  test('S3 — COMMERCIAL autorisé sur les endpoints bulk (API)', async ({ browser }) => {
    const { request } = await loginCommercial(browser)
    const total = await bulkPreview(request, {
      category: 'INFO', title: `E2E comm ${Date.now().toString(36)}`, content: 'Preview commercial',
      channels: ['IN_APP'], targetType: 'ALL_CLIENTS', targetData: {},
    })
    expect(total).toBeGreaterThan(0)
    const list = await request.get('/api/gestion/messages-bulk')
    expect(list.status()).toBe(200)
  })

  test('S4 — OPERATIONS → 403 sur /api/gestion/messages-bulk/*', async ({ browser }) => {
    const { request: adminReq } = await loginAdmin(browser)
    const ops = await adminCreateStaff(adminReq, 'Ops E2E Mass', 'OPERATIONS')
    const ctx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE })
    // 1re connexion staff : enrôlement TOTP (session NON posée — D5)
    const enroll = await ctx.request.post('/api/auth/gestion/login', {
      data: { email: ops.email, password: ops.password },
    })
    const enrollData = (await enroll.json()) as { totpEnrollment?: { secret: string } }
    expect(enrollData.totpEnrollment?.secret).toBeTruthy()
    // 2e passe : code TOTP du secret d'enrôlement → session valide
    const login = await ctx.request.post('/api/auth/gestion/login', {
      data: { email: ops.email, password: ops.password, totpCode: generateSync({ secret: enrollData.totpEnrollment!.secret }) },
    })
    expect(login.status()).toBe(200)
    const req = ctx.request

    const preview = await req.post('/api/gestion/messages-bulk/preview', {
      data: { category: 'INFO', title: 'Tentative ops', content: 'X', channels: ['IN_APP'], targetType: 'ALL_CLIENTS', targetData: {} },
    })
    expect(preview.status()).toBe(403)

    const send = await req.post('/api/gestion/messages-bulk/send', {
      data: { category: 'INFO', title: 'Tentative ops', content: 'X', channels: ['IN_APP'], targetType: 'ALL_CLIENTS', targetData: {} },
    })
    expect(send.status()).toBe(403)

    const list = await req.get('/api/gestion/messages-bulk')
    expect(list.status()).toBe(403)

    const one = await req.get('/api/gestion/messages-bulk/whatever-id')
    expect(one.status()).toBe(403)
  })

  test('S5 — le client reçoit la notification sur le portail (isolation clientId)', async ({ browser }) => {
    const { id: clientId } = await seedMassClient()
    const portalUser = await seedClientUser(clientId)

    // Envoi par COMMERCIAL via API (preview → send avec expectedCount)
    const { request } = await loginCommercial(browser)
    const title = `Portail notif ${Date.now().toString(36)}`
    const total = await bulkPreview(request, {
      category: 'ALERT', title, content: 'Notification portail E2E.', channels: ['IN_APP'], targetType: 'ALL_CLIENTS', targetData: {},
    })
    const send = await request.post('/api/gestion/messages-bulk/send', {
      data: { category: 'ALERT', title, content: 'Notification portail E2E.', channels: ['IN_APP'], targetType: 'ALL_CLIENTS', targetData: {}, expectedCount: total },
    })
    expect(send.status()).toBe(200)
    const sent = (await send.json()) as { ok: boolean; result: { reference: string; sentCount: number } }
    expect(sent.ok).toBe(true)
    expect(sent.result.sentCount).toBe(total)

    // Le client voit la notification via son portail (withClientScope)
    const pctx = await browser.newContext({ baseURL: process.env.BASE_URL ?? 'http://localhost:3000', storageState: EMPTY_STATE })
    const login = await pctx.request.post('/api/auth/portail/login', {
      data: { email: portalUser.email, password: portalUser.password },
    })
    expect(login.status()).toBe(200)
    const notif = await pctx.request.get('/api/portail/notifications')
    expect(notif.status()).toBe(200)
    const data = (await notif.json()) as { items: { type: string; title: string }[] }
    expect(data.items.some((n) => n.type === 'MASS_MESSAGE' && n.title === title)).toBe(true)
  })
})
