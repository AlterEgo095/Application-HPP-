/**
 * Phase 8H-1 — Offline étendu (D-P8H-1) : specs e2e mode avion.
 *
 * Pattern offline établi (spec 05, INC-8D2-4) : coupure réseau SANS
 * rechargement (les chunks Turbopack dev ne sont pas servis hors ligne) —
 * l'utilisateur reste sur la page déjà rendue, les interactions partent en
 * queue IndexedDB, et le retour réseau rejoue la queue (initOfflineQueue).
 *
 * ⚠ Discipline rate-limit : les endpoints consent/profile sont limités à
 * 10/min/user — la vérification post-sync interroge la DB via Prisma (pattern
 * seedAuditRows), JAMAIS l'API en boucle.
 *
 * 1. Consentement : toggle OFFLINE → optimiste + queue → retour réseau →
 *    replay → le serveur reflète la décision (vérif DB).
 * 2. WhatsApp : PATCH OFFLINE → queue → retour réseau → serveur reflète (vérif DB).
 * 3. Templates : page déjà rendue reste consultable hors ligne (0 crash).
 */
import { test, expect } from '@playwright/test'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import { authedRequest } from './helpers'
import { ensureAdminUser } from './helpers-p75'

const STAMP = Date.now()
const WA_NUMBER = `+24399${(STAMP % 100000000).toString().padStart(8, '0')}`

/** Session CLIENT portail pure-API (pas de TOTP) — pattern spec 24. */
async function clientSession(browser: Browser): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3000', viewport: { width: 390, height: 844 } })
  const res = await ctx.request.post('/api/auth/portail/login', {
    data: { email: 'e2e-client-b@test.hpph.net', password: 'E2eB!2026x' },
  })
  if (!res.ok()) throw new Error(`login CLIENT → ${res.status()}`)
  return { ctx, page: await ctx.newPage() }
}

/** Nettoie l'état consent + tracking du user e2e (déterminisme, accès DB direct). */
async function resetClientTracking(): Promise<void> {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    const u = await db.user.findUnique({ where: { email: 'e2e-client-b@test.hpph.net' }, select: { id: true } })
    if (!u) return
    await db.userConsent.deleteMany({ where: { userId: u.id } })
    await db.user.update({
      where: { id: u.id },
      data: { whatsappNumber: null, deviceModel: null, deviceOs: null, lastKnownLocation: null, analyticsSessionCount: 0, analyticsLastActionAt: null },
    })
  } finally {
    await db.$disconnect()
  }
}

/** Lit l'état serveur d'un consentement (accès DB direct — 0 rate limit). */
async function readConsentState(consentType: string): Promise<{ granted: boolean; revokedAt: Date | null } | null> {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    const u = await db.user.findUnique({ where: { email: 'e2e-client-b@test.hpph.net' }, select: { id: true } })
    if (!u) return null
    const row = await db.userConsent.findUnique({
      where: { userId_consentType: { userId: u.id, consentType } },
      select: { granted: true, revokedAt: true },
    })
    return row
  } finally {
    await db.$disconnect()
  }
}

/** Lit le whatsappNumber serveur (accès DB direct). */
async function readWhatsapp(): Promise<string | null> {
  const { PrismaClient } = await import('@prisma/client')
  const db = new PrismaClient()
  try {
    const u = await db.user.findUnique({ where: { email: 'e2e-client-b@test.hpph.net' }, select: { whatsappNumber: true } })
    return u?.whatsappNumber ?? null
  } finally {
    await db.$disconnect()
  }
}

test.describe.serial('8H-1 Offline étendu', () => {
  test.beforeAll(async () => {
    await ensureAdminUser()
    await resetClientTracking()
  })

  test('1. Consentement : toggle hors ligne → queue → retour réseau → serveur reflète', async ({ browser }) => {
    const { ctx, page } = await clientSession(browser)
    try {
      // Chargement ONLINE (peuple le cache IndexedDB 24 h + état de la page)
      await page.goto('/portail/profile/consent')
      // Contenu réel (pas le skeleton) : le switch est rendu
      const sw = page.locator('#consent-DEVICE_INFO')
      await expect(sw).toBeVisible({ timeout: 20_000 })

      // MODE AVION (sans rechargement — pattern spec 05) : OfflineBanner visible
      await ctx.setOffline(true)
      await page.waitForTimeout(1500)
      await expect(page.locator('text=Hors ligne — les données affichées sont les dernières synchronisées')).toBeVisible({ timeout: 10_000 })

      // Toggle DEVICE_INFO ON → optimiste + mutation en queue (consent-grant)
      await sw.click()
      await expect(sw).toHaveAttribute('data-state', 'checked')
      // Badge global « ⏳ N en attente de sync » (OfflineBanner)
      await expect(page.locator('text=en attente de sync').first()).toBeVisible({ timeout: 10_000 })

      // RETOUR RÉSEAU : reload (comportement réel : l'utilisateur revient sur
      // l'app) → boot replay initOfflineQueue (+2 s) → vérif DB (0 rate limit)
      await ctx.setOffline(false)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(sw).toBeVisible({ timeout: 20_000 })
      const deadline = Date.now() + 20_000
      let granted = false
      while (Date.now() < deadline && !granted) {
        const row = await readConsentState('DEVICE_INFO')
        granted = !!row?.granted && !row?.revokedAt
        if (!granted) await page.waitForTimeout(1500)
      }
      expect(granted).toBe(true)
    } finally {
      await ctx.setOffline(false)
      await ctx.close()
    }
  })

  test('2. WhatsApp : PATCH hors ligne → queue → retour réseau → serveur reflète', async ({ browser }) => {
    const { ctx, page } = await clientSession(browser)
    try {
      // Pré-requis éditeur : consentement WHATSAPP actif (1 seul appel API)
      const grant = await ctx.request.post('/api/portail/profile/consent/WHATSAPP')
      expect(grant.ok()).toBe(true)
      await page.goto('/portail/profile')
      const input = page.getByRole('textbox', { name: 'Numéro WhatsApp' })
      await expect(input).toBeVisible({ timeout: 20_000 })

      // MODE AVION : saisie + enregistrement → queue whatsapp-update (PATCH)
      await ctx.setOffline(true)
      await page.waitForTimeout(1500)
      await input.fill(WA_NUMBER)
      const save = page.getByRole('button', { name: 'Enregistrer le numéro WhatsApp' })
      await expect(save).toBeEnabled()
      await save.click()
      await expect(page.getByText('en attente de synchronisation')).toBeVisible({ timeout: 10_000 })

      // RETOUR RÉSEAU : reload → boot replay PATCH → vérif DB (0 rate limit)
      await ctx.setOffline(false)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(input).toBeVisible({ timeout: 20_000 })
      const deadline = Date.now() + 20_000
      let saved = false
      while (Date.now() < deadline && !saved) {
        saved = (await readWhatsapp()) === WA_NUMBER
        if (!saved) await page.waitForTimeout(1500)
      }
      expect(saved).toBe(true)
    } finally {
      await ctx.setOffline(false)
      await ctx.close()
    }
  })

  test('3. Templates : page déjà rendue reste consultable hors ligne (0 crash)', async ({ page, context }) => {
    await authedRequest(page.request as never).catch(() => undefined)
    // Chargement ONLINE → cache IndexedDB rempli (gestion-templates, 1 h)
    await page.goto('/gestion/more/templates')
    await expect(page.getByTestId('tpl-signatures-section')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('tpl-templates-section')).toBeVisible()
    // Chunk lazy de la palette ⌘K : forcer son chargement AVANT la coupure
    // (en dev, un chunk Turbopack demandé hors ligne → ChunkLoadError → crash
    // applicatif ; en prod le chunk est pré-caché par sw.js — artefact dev).
    // Le listener ⌘K vit DANS le chunk → boucle retry (pattern spec 22).
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('ControlOrMeta+k')
      try {
        await expect(page.getByTestId('palette-input')).toBeVisible({ timeout: 2500 })
        break
      } catch {
        /* chunk pas encore monté → nouvelle tentative */
      }
    }
    await expect(page.getByTestId('palette-input')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('palette-input')).toBeHidden({ timeout: 10_000 })

    // MODE AVION (sans rechargement) : sections + données restent affichées
    await context.setOffline(true)
    try {
      await page.waitForTimeout(1500)
      await expect(page.locator('text=Hors ligne — les données affichées sont les dernières synchronisées')).toBeVisible({ timeout: 10_000 })
      await expect(page.getByTestId('tpl-signatures-section')).toBeVisible()
      await expect(page.getByTestId('tpl-templates-section')).toBeVisible()
    } finally {
      await context.setOffline(false)
    }
  })
})
