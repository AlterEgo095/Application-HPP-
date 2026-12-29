/**
 * Phase 8D-3 — Assistant IA chat (e2e, §2.4).
 * 3 tests : ADMIN/COMMERCIAL chat ok · API 200 · OPERATIONS 403 (page masquée).
 * Le SDK IA réel est appelé — la réponse (IA ou fallback rule-based) est
 * TOUJOURS disponible : on asserte une bulle non vide, pas un texte exact.
 */
import { test, expect, type Browser } from '@playwright/test'
import { generateSync } from 'otplib'
import { COMMERCIAL_TOTP_SECRET } from './helpers-p75'

const BASE = 'http://localhost:3000'
const EMPTY_STATE = { cookies: [] as never[], origins: [] as never[] }

test.describe('8D-3 assistant IA', () => {
  test('T1 — COMMERCIAL : suggestions + envoi « Résumé du jour » → bulle assistant', async ({ page }) => {
    // storageState partagé = COMMERCIAL (global-setup)
    await page.goto('/gestion/assistant')
    await expect(page.getByTestId('assistant-chat')).toBeVisible({ timeout: 15000 })
    const suggestions = page.getByTestId('assistant-suggestions')
    await expect(suggestions).toBeVisible({ timeout: 15000 })
    await expect(suggestions.locator('button')).toHaveCount(5)
    // Envoi via la suggestion rapide
    await suggestions.getByRole('button', { name: 'Résumé du jour' }).click()
    const bubble = page.getByTestId('assistant-turn-assistant').first()
    await expect(bubble).toBeVisible({ timeout: 25000 })
    const text = (await bubble.textContent()) ?? ''
    expect(text.trim().length).toBeGreaterThan(5)
    // Historique session persisté en localStorage
    const stored = await page.evaluate(() => localStorage.getItem('hpp_assistant_history'))
    expect(stored).toBeTruthy()
  })

  test('T2 — API : GET sonde 200 + POST chat 200 (response string)', async ({ request }) => {
    const probe = await request.get('/api/gestion/assistant/chat')
    expect(probe.status()).toBe(200)
    const p = (await probe.json()) as { ok: boolean; suggestions: string[] }
    expect(p.ok).toBe(true)
    expect(p.suggestions).toHaveLength(5)
    const chat = await request.post('/api/gestion/assistant/chat', {
      data: { message: 'Factures impayées' },
    })
    expect(chat.status()).toBe(200)
    const c = (await chat.json()) as { response: string; suggestions: string[]; fallbackUsed: boolean; iaAvailable: boolean }
    expect(typeof c.response).toBe('string')
    expect(c.response.length).toBeGreaterThan(0)
    expect(c.suggestions).toHaveLength(5)
    expect(typeof c.fallbackUsed).toBe('boolean')
  })

  test('T3 — OPERATIONS : 403 sur GET/POST chat + page masquée (Accès réservé)', async ({ browser }) => {
    // Secret TOTP FIXE posé via Prisma (pattern global-setup ensureCommercialTotpSecret).
    const { PrismaClient } = await import('@prisma/client')
    const prisma = new PrismaClient()
    try {
      await prisma.user.update({
        where: { email: 'operations@hpph.net' },
        data: { totpSecret: COMMERCIAL_TOTP_SECRET, isActive: true },
      })
    } finally {
      await prisma.$disconnect()
    }
    // Login OPERATIONS déterministe
    const ctx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE, viewport: { width: 390, height: 844 } })
    const res = await ctx.request.post('/api/auth/gestion/login', {
      data: {
        email: 'operations@hpph.net',
        password: process.env.SEED_OPERATIONS_PASSWORD ?? 'HppOperations2026!',
        totpCode: generateSync({ secret: COMMERCIAL_TOTP_SECRET }),
      },
    })
    expect(res.ok(), `login OPERATIONS → ${res.status()} ${await res.text()}`).toBeTruthy()
    // Session OPERATIONS active → RBAC strict sur l'assistant
    const g = await ctx.request.get('/api/gestion/assistant/chat')
    expect(g.status()).toBe(403)
    const p = await ctx.request.post('/api/gestion/assistant/chat', { data: { message: 'test' } })
    expect(p.status()).toBe(403)
    // UI : la page affiche l'écran d'accès refusé (sonde 403)
    const page = await ctx.newPage()
    await page.goto('/gestion/assistant')
    await expect(page.getByText('Accès réservé')).toBeVisible({ timeout: 15000 })
    await ctx.close()
  })
})
