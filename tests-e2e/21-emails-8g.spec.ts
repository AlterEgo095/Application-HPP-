/**
 * Phase 8G — Specs e2e 21 : Emails (composer 2 étapes, journal metadata-only, retry ADMIN).
 *
 * MODE DORMANT (D-P8G-6=A) : sans SMTP configuré (.env dev sans SMTP_*), les
 * emails restent PENDING (file) — c'est le statut réel attendu, affirmé partout.
 * Composer : confirmation obligatoire en 2 étapes (jamais d'auto-send).
 * Liste : metadata only (subject, to, statut) — le body n'est jamais affiché.
 * Retry : ADMIN uniquement ; bouton visible sur FAILED ou PENDING avec
 * retryCount > 0 → un EmailLog PENDING retryCount=1 est seedé en DB (mode
 * dormant : le cron daily ne touche pas la file, l'état seedé est stable).
 * OPERATIONS : la page est servie (garde middleware = session), mais l'API
 * refuse (403) → page vide (EmptyState), pas de guard page dédié.
 */
import { test, expect } from '@playwright/test'
import { loginStaff, authedRequest } from './helpers'
import { ensureAdminUser, loginAdmin, adminCreateStaff, ADMIN_E2E } from './helpers-p75'
import { generateSync } from 'otplib'
import type { APIRequestContext, BrowserContext } from '@playwright/test'

/** Login staff avec TOTP fixe posé via Prisma (INC-8D2-5 : un staff jetable
 *  sans totpSecret déclenche le flow totpEnrollment → pas de cookie de session). */
async function loginStaffTotp(browser: Browser, email: string, password: string, totpSecret: string): Promise<{ request: APIRequestContext; ctx: BrowserContext }> {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3000' })
  const res = await ctx.request.post('/api/auth/gestion/login', {
    data: { email, password, totpCode: generateSync({ secret: totpSecret }) },
  })
  if (!res.ok()) throw new Error(`login ${email} → ${res.status()}`)
  return { request: ctx.request, ctx }
}

/** Pose un secret TOTP FIXE sur un user staff (idempotent, DB e2e/dev uniquement). */
async function setTotpSecret(email: string, totpSecret: string): Promise<void> {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    await db.user.update({ where: { email }, data: { totpSecret, backupCodes: null } })
  } finally {
    await db.$disconnect()
  }
}

const STAMP = Date.now()
const TO_EMAIL = `e2e-8g-${STAMP}@example.com`
const SUBJECT_SENT = `E2E 8G ${STAMP} — email de test`
const BODY = '<p>Message de test e2e 8G (mode dormant SMTP).</p>'
const RETRY_SUBJECT = `E2E 8G RETRY ${STAMP}`
const EMAIL_SUBJECTS = [SUBJECT_SENT, RETRY_SUBJECT]

test.describe.serial('8G Emails — composer, journal, retry', () => {
  let seedEmailId = ''

  test.beforeAll(async () => {
    await ensureAdminUser()
    // Seed d'un EmailLog PENDING + retryCount=1 → bouton retry affiché pour
    // l'ADMIN (règle UI : FAILED, ou PENDING déjà retenté). Le commercial ne
    // voit jamais le bouton (403 probe /api/gestion/users).
    const { PrismaClient } = await import('@prisma/client')
    const db = new PrismaClient()
    try {
      const admin = await db.user.findUnique({ where: { email: ADMIN_E2E.email }, select: { id: true } })
      const row = await db.emailLog.create({
        data: {
          from: 'hpp@hpph.net',
          to: TO_EMAIL,
          subject: RETRY_SUBJECT,
          body: '<p>Seed e2e 8G retry (mode dormant).</p>',
          status: 'PENDING',
          retryCount: 1,
          sentBy: admin?.id ?? 'e2e',
        },
      })
      seedEmailId = row.id
    } finally {
      await db.$disconnect()
    }
  })

  test.afterAll(async () => {
    // Cleanup : les rows email de test ne restent pas dans le journal partagé.
    const { PrismaClient } = await import('@prisma/client')
    const db = new PrismaClient()
    try {
      await db.emailLog.deleteMany({ where: { subject: { in: EMAIL_SUBJECTS } } })
    } finally {
      await db.$disconnect()
    }
  })

  test('1. COMMERCIAL compose + envoie un email de test → log visible avec statut PENDING (dormant)', async ({ page }) => {
    await loginStaff(page)
    await page.goto('/gestion/emails')
    await expect(page.getByTestId('email-new')).toBeVisible()
    await page.getByTestId('email-new').click()
    await expect(page.getByTestId('email-composer')).toBeVisible()

    // Étape 1 : formulaire (to / objet / corps)
    await page.getByTestId('composer-to').fill(TO_EMAIL)
    await page.getByTestId('composer-subject').fill(SUBJECT_SENT)
    await page.getByTestId('composer-body').fill(BODY)
    await page.getByTestId('composer-confirm').click()

    // Étape 2 : aperçu sanitizé + récap, confirmation explicite (jamais d'auto-send)
    await expect(page.getByTestId('composer-preview')).toBeVisible()
    await expect(page.getByTestId('composer-preview')).toContainText('Message de test e2e 8G')
    await page.getByTestId('composer-send').click()

    // Mode dormant : toast « Email enregistré » + file SMTP en attente (PENDING)
    const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Email enregistré' })
    await expect(toast).toBeVisible()
    await expect(toast).toContainText('File SMTP en attente')

    // La liste ne se rafraîchit pas automatiquement après envoi → reload.
    await page.reload()
    const row = page.locator('[data-testid="email-row"]').filter({ hasText: SUBJECT_SENT }).first()
    await expect(row).toBeVisible()
    await expect(row).toContainText(TO_EMAIL)
    // Statut réel attendu : PENDING (SMTP absent en dev → sendEmailLog dormant)
    await expect(row.getByText('PENDING', { exact: true })).toBeVisible()
    // COMMERCIAL : pas de bouton retry (ADMIN only)
    await expect(row.getByTestId('email-retry')).toHaveCount(0)
  })

  test('2. Journal metadata-only : email listé avec destinataire + objet, filtre PENDING', async ({ page }) => {
    await loginStaff(page)
    await page.goto('/gestion/emails')
    const row = page.locator('[data-testid="email-row"]').filter({ hasText: SUBJECT_SENT }).first()
    await expect(row).toBeVisible()
    await expect(row).toContainText(SUBJECT_SENT)
    await expect(row).toContainText(TO_EMAIL)

    // Filtre statut via data-testid : le filtre PENDING conserve l'email
    const filter = page.getByTestId('email-filter-PENDING')
    await filter.click()
    await expect(filter).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('[data-testid="email-row"]').filter({ hasText: SUBJECT_SENT }).first()).toBeVisible()
  })

  test('3. ADMIN : action retry disponible sur un email en file ; OPERATIONS : API 403 + page sans données', async ({ browser, request }) => {
    await authedRequest(request)

    // --- ADMIN (session dédiée via helper) ---
    const admin = await loginAdmin(browser)
    // Staff OPERATIONS jetable créé via l'API ADMIN (avant fermeture du ctx)
    const ops = await adminCreateStaff(admin.request, 'E2E Ops 8G', 'OPERATIONS')

    await admin.page.goto('/gestion/emails')
    const seedRow = admin.page.locator('[data-testid="email-row"]').filter({ hasText: RETRY_SUBJECT }).first()
    await expect(seedRow).toBeVisible()
    // probe /api/gestion/users OK → isAdmin → bouton retry visible (PENDING retenté)
    const retryBtn = seedRow.getByTestId('email-retry')
    await expect(retryBtn).toBeVisible()
    await retryBtn.click()
    // Dormant : la nouvelle tentative reste en file → toast attendu
    const toast = admin.page.locator('[data-sonner-toast]').filter({ hasText: 'Nouvelle tentative enregistrée' })
    await expect(toast).toBeVisible()
    // API : retry ADMIN → 200, statut PENDING (dormant — jamais d'erreur SMTP)
    const retryRes = await admin.request.post(`/api/gestion/emails/${seedEmailId}/retry`)
    expect(retryRes.status()).toBe(200)
    expect(((await retryRes.json()) as { status: string }).status).toBe('PENDING')
    await admin.ctx.close()

    // --- OPERATIONS : page servie (garde = session) mais API refusée ---
    // INC-8D2-5 : le staff jetable doit avoir un totpSecret FIXE sinon le login
    // renvoie totpEnrollment (200 mais sans cookie) → 401 sur les appels suivants.
    const OPS_TOTP = 'OPSQG3DPEHPK3PXPE2EOPSQG3DPEHPKP' // Base32 valide (A-Z + 2-7)
    await setTotpSecret(ops.email, OPS_TOTP)
    const opsSession = await loginStaffTotp(browser, ops.email, ops.password, OPS_TOTP)
    const opsReq = opsSession.request
    expect((await opsReq.get('/api/gestion/emails/log?limit=5')).status()).toBe(403)
    expect(
      (await opsReq.post('/api/gestion/emails/send', { data: { to: TO_EMAIL, subject: 'x', body: 'x' } })).status(),
    ).toBe(403)
    expect((await opsReq.post(`/api/gestion/emails/${seedEmailId}/retry`)).status()).toBe(403)

    const opsPage = await (opsSession.ctx as BrowserContext).newPage()
    await opsPage.goto('/gestion/emails')
    // La page est rendue (middleware session OK), mais aucun log n'est chargé
    await expect(opsPage.getByTestId('email-new')).toBeVisible()
    await expect(opsPage.locator('[data-testid="email-row"]')).toHaveCount(0)
    await expect(opsPage.getByText('Aucun email')).toBeVisible() // EmptyState — pas de guard page dédié
    await opsSession.ctx.close()
  })
})
