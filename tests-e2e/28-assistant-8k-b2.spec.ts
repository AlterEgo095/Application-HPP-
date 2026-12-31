/**
 * Phase 8K-B2 (P0-3) — e2e assistant IA streaming + markdown.
 *
 * 1. ADMIN — markdown rendu dans la bulle (gras, liste, tableau GFM, lien
 *    noopener) + XSS INERTE : <script> affiché comme texte (0 balise script
 *    dans la bulle) — via SSE mocké (déterministe, sans clé NVIDIA).
 * 2. ADMIN — fallback TRANSPARENT : event fallback mocké → toast
 *    « mode basique » + réponse rule-based rendue en markdown.
 * 3. ADMIN — plomberie SSE RÉELLE (serveur dev, sans mock) : la réponse
 *    arrive en markdown non vide — fallback rule-based (pas de clé) OU
 *    streaming NVIDIA (clé présente) — le filet 8D-3 reste impeccable.
 * 4. OPERATIONS — POST SSE → 403 inchangé (RBAC strict streaming = bloc).
 */
import { test, expect } from '@playwright/test'
import { generateSync } from 'otplib'
import { loginAdmin, ensureAdminUser, COMMERCIAL_TOTP_SECRET } from './helpers-p75'

/** Corps SSE mocké : open + tokens markdown + XSS + done. */
const SSE_MARKDOWN_BODY = [
  'event: open\ndata: {"ok":true}\n\n',
  'event: token\ndata: {"t":"**Résumé du jour**\\n\\n"}\n\n',
  'event: token\ndata: {"t":"- **Clients actifs** : 42\\n- Devis en attente : 3\\n\\n"}\n\n',
  'event: token\ndata: {"t":"| Mois | CA USD |\\n|---|---|\\n| Déc | 1500 |\\n\\n"}\n\n',
  'event: token\ndata: {"t":"<script>alert(1)</script>\\n\\n"}\n\n',
  'event: token\ndata: {"t":"— [HPP](https://hpph.net)"}\n\n',
  'event: done\ndata: {"fallbackUsed":false,"iaAvailable":true,"provider":"nvidia","mode":"stream","suggestions":["Résumé du jour","Clients à relancer","Top 5 clients","Factures impayées","Expéditions en transit"]}\n\n',
].join('')

/** Corps SSE mocké : fallback transparent (provider KO). */
const SSE_FALLBACK_BODY = [
  'event: open\ndata: {"ok":true}\n\n',
  'event: fallback\ndata: {"response":"Réponse rule-based de secours — 42 clients actifs, 3 devis en attente.","suggestions":["Résumé du jour","Clients à relancer","Top 5 clients","Factures impayées","Expéditions en transit"]}\n\n',
  'event: done\ndata: {"fallbackUsed":true,"iaAvailable":false,"mode":"stream"}\n\n',
].join('')

/** N'intercepte QUE le POST chat (le GET sonde du montage va au serveur réel). */
function mockChatPost(body: string) {
  return async (route: import('@playwright/test').Route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform' },
      body,
    })
  }
}

test.describe('8K-B2 — Assistant IA streaming + markdown', () => {
  // ADMIN e2e créé/maintenu ici : les specs 27/28 sont lançables isolément
  // (DB fraîche — globalSetup ne crée que le COMMERCIAL).
  test.beforeAll(async () => {
    await ensureAdminUser()
  })

  test('1. ADMIN — markdown rendu (gras, liste, tableau GFM, lien noopener) + XSS inerte', async ({ browser }) => {
    test.setTimeout(90_000)
    const admin = await loginAdmin(browser)
    try {
      await admin.page.route('**/api/gestion/assistant/chat', mockChatPost(SSE_MARKDOWN_BODY))
      await admin.page.goto('/gestion/assistant')
      await expect(admin.page.getByTestId('assistant-chat')).toBeVisible()
      await expect(admin.page.getByTestId('assistant-suggestions').locator('button')).toHaveCount(5)

      await admin.page.getByLabel("Message à l'assistant").fill('Résumé du jour — e2e-b2')
      await admin.page.getByRole('button', { name: 'Envoyer le message' }).click()

      const markdown = admin.page.getByTestId('assistant-markdown').first()
      await expect(markdown).toBeVisible({ timeout: 15_000 })
      const text = await markdown.innerText()
      // markdown PARSE : plus de ** littéral, contenu présent
      expect(text).toContain('Résumé du jour')
      expect(text).toContain('Clients actifs : 42')
      expect(text).toContain('Déc')
      expect(text).not.toContain('**')
      // XSS INERTE : 0 balise script dans la bulle, texte visible
      await expect(admin.page.getByTestId('assistant-markdown').locator('script')).toHaveCount(0)
      expect(text).toContain('alert(1)')
      // liste + tableau GFM rendus
      await expect(markdown.locator('li')).toHaveCount(2)
      await expect(markdown.locator('table')).toHaveCount(1)
      await expect(markdown.locator('th').first()).toContainText('Mois')
      // lien sécurisé
      const link = markdown.locator('a')
      await expect(link).toHaveCount(1)
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow')
      // fin de flux : busy disparu
      await expect(admin.page.getByTestId('assistant-busy')).toHaveCount(0)
    } finally {
      await admin.ctx.close()
    }
  })

  test('2. ADMIN — fallback transparent → toast « mode basique » + réponse rule-based en markdown', async ({ browser }) => {
    test.setTimeout(90_000)
    const admin = await loginAdmin(browser)
    try {
      await admin.page.route('**/api/gestion/assistant/chat', mockChatPost(SSE_FALLBACK_BODY))
      await admin.page.goto('/gestion/assistant')
      await expect(admin.page.getByTestId('assistant-chat')).toBeVisible()

      await admin.page.getByLabel("Message à l'assistant").fill('Clients à relancer — e2e-b2-fallback')
      await admin.page.getByRole('button', { name: 'Envoyer le message' }).click()

      await expect(admin.page.getByTestId('assistant-markdown').first()).toBeVisible({ timeout: 15_000 })
      await expect(admin.page.getByTestId('assistant-markdown').first()).toContainText('Réponse rule-based de secours')
      // toast « mode basique »
      await expect(admin.page.getByText('Réponse générée hors IA (mode basique)')).toBeVisible({ timeout: 10_000 })
      await expect(admin.page.getByTestId('assistant-busy')).toHaveCount(0)
    } finally {
      await admin.ctx.close()
    }
  })

  test('3. ADMIN — plomberie SSE réelle (serveur dev) : réponse markdown non vide (fallback OU streaming)', async ({ browser }) => {
    test.setTimeout(120_000)
    const admin = await loginAdmin(browser)
    try {
      await admin.page.goto('/gestion/assistant')
      await expect(admin.page.getByTestId('assistant-chat')).toBeVisible()
      await expect(admin.page.getByTestId('assistant-suggestions').locator('button')).toHaveCount(5)

      await admin.page.getByLabel("Message à l'assistant").fill('Résumé du jour — e2e-b2-réel')
      await admin.page.getByRole('button', { name: 'Envoyer le message' }).click()

      // Sans clé NVIDIA → SSE fallback rule-based ; avec clé → streaming markdown.
      // Dans les deux cas : markdown non vide, 0 <think> exposé, busy disparu.
      const markdown = admin.page.getByTestId('assistant-markdown').first()
      await expect(markdown).toBeVisible({ timeout: 30_000 })
      const text = await markdown.innerText()
      expect(text.length).toBeGreaterThan(5)
      expect(text).not.toContain('<think>')
      await expect(admin.page.getByTestId('assistant-busy')).toHaveCount(0)
    } finally {
      await admin.ctx.close()
    }
  })

  test('4. OPERATIONS — POST SSE → 403 inchangé (RBAC strict)', async ({ browser }) => {
    test.setTimeout(90_000)
    // Pattern déterministe du spec 13 (T3) : compte seedé + secret TOTP fixe.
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
    const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } })
    const login = await ctx.request.post('/api/auth/gestion/login', {
      data: { email: 'operations@hpph.net', password: process.env.SEED_OPERATIONS_PASSWORD ?? 'HppOperations2026!', totpCode: generateSync({ secret: COMMERCIAL_TOTP_SECRET }) },
    })
    expect(login.ok(), `login OPERATIONS → ${login.status()}`).toBeTruthy()
    try {
      // RBAC strict : le POST avec Accept SSE reçoit 403 COMME le bloc (403 avant toute IA)
      const res = await ctx.request.post('/api/gestion/assistant/chat', {
        data: { message: 'probe SSE OPERATIONS' },
        headers: { accept: 'text/event-stream' },
      })
      expect(res.status()).toBe(403)
      const body = (await res.json()) as { error: string }
      expect(body.error).toBe('Accès refusé pour ce rôle')
    } finally {
      await ctx.close()
    }
  })
})
