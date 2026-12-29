/**
 * Phase 8I — LLM swap NVIDIA NIM (audit 8I B-2/B-4) — e2e assistant 8I.
 *
 * GO Étape 4 : ≥ 3 specs Playwright nouveaux.
 * 1. ADMIN — chat depuis l'UI : bulle de réponse rendue en MARKDOWN 8I
 *    (data-testid assistant-markdown), busy disparu, contenu non vide.
 * 2. ADMIN — contrat API 8I : provider + durationMs + cohérence
 *    iaAvailable ⇔ fallbackUsed (les valeurs exactes dépendent de l'env du
 *    serveur : NVIDIA_API_KEY présente → nvidia ; absente → rule-based).
 * 3. ADMIN — audit metadata-only enrichi 8I : AI_CHAT_REQUEST contient
 *    provider + durationMs (nombre), JAMAIS le contenu du message.
 * 4. ADMIN — clear history : le localStorage de session est vidé.
 *
 * Robustesse : le serveur e2e charge le .env (comme pm2 le fait sur le VPS)
 * → le chemin NVIDIA réel est exercé ici quand la clé est présente ; sans
 * clé, le filet rule-based 8D-3 doit rester impeccable.
 */
import { test, expect } from '@playwright/test'
import { loginAdmin } from './helpers-p75'

test.describe('8I — Assistant IA NVIDIA (LLM swap)', () => {
  test('1. ADMIN — chat UI : réponse rendue en markdown 8I (bulle assistant-markdown)', async ({ browser }) => {
    test.setTimeout(120_000) // appel LLM réel possible : ~3-7 s (+ TOTP loginAdmin)
    const admin = await loginAdmin(browser)
    try {
      await admin.page.goto('/gestion/assistant')
      await expect(admin.page.getByTestId('assistant-chat')).toBeVisible()
      await expect(admin.page.getByTestId('assistant-suggestions').locator('button')).toHaveCount(5)

      await admin.page.getByLabel("Message à l'assistant").fill('Résumé du jour — e2e-8i')
      await admin.page.getByRole('button', { name: 'Envoyer le message' }).click()
      await expect(admin.page.getByTestId('assistant-turn-user')).toContainText('Résumé du jour — e2e-8i')

      // Réponse 8I : la bulle assistant embarque le rendu markdown (react-markdown)
      await expect(admin.page.getByTestId('assistant-turn-assistant')).toBeVisible({ timeout: 30_000 })
      const markdown = admin.page.getByTestId('assistant-markdown')
      await expect(markdown).toBeVisible()
      const rendered = await markdown.innerText()
      expect(rendered.length).toBeGreaterThan(0)
      expect(rendered).not.toContain('<think>') // raisonnement jamais exposé (8I)
      await expect(admin.page.getByTestId('assistant-busy')).toHaveCount(0)
    } finally {
      await admin.ctx.close()
    }
  })

  test('2. ADMIN — contrat API 8I : provider + durationMs + cohérence iaAvailable', async ({ browser }) => {
    test.setTimeout(120_000)
    const admin = await loginAdmin(browser)
    try {
      const post = await admin.request.post('/api/gestion/assistant/chat', {
        data: { message: 'Clients à relancer — e2e-8i contrat' },
      })
      expect(post.status()).toBe(200)
      const body = (await post.json()) as {
        response: string
        suggestions: string[]
        fallbackUsed: boolean
        iaAvailable: boolean
        provider?: string
        durationMs?: number
      }
      expect(body.response.length).toBeGreaterThan(0)
      expect(body.suggestions).toHaveLength(5)
      // cohérence du contrat (fallback ⇔ IA indisponible)
      expect(body.iaAvailable).toBe(!body.fallbackUsed)
      if (!body.fallbackUsed) {
        expect(body.provider).toBe('nvidia')
        expect(typeof body.durationMs).toBe('number')
        expect(body.durationMs as number).toBeGreaterThanOrEqual(0)
        expect(body.durationMs as number).toBeLessThan(20_000) // garde 8D-3 (15 s) + marge
      }
    } finally {
      await admin.ctx.close()
    }
  })

  test('3. ADMIN — audit AI_CHAT_REQUEST metadata-only enrichi 8I (provider + durationMs)', async ({ browser }) => {
    test.setTimeout(120_000)
    const admin = await loginAdmin(browser)
    try {
      const marker = `PII-NE-LOG-8I-${Date.now()}`
      const post = await admin.request.post('/api/gestion/assistant/chat', {
        data: { message: `Résumé du jour ${marker}` },
      })
      expect(post.status()).toBe(200)

      const res = await admin.request.get('/api/gestion/audit?action=AI_CHAT_REQUEST')
      expect(res.status()).toBe(200)
      const page = (await res.json()) as { items: { id: string; action: string; meta: string | null }[] }
      const row = page.items.find((i) => i.meta && i.meta.includes(marker))
      // le texteLength du message est loggé, jamais son contenu : le marker
      // ne doit apparaître dans AUCUN meta
      for (const i of page.items) {
        if (i.meta) {
          expect(i.meta).not.toContain(marker)
          const meta = JSON.parse(i.meta) as Record<string, unknown>
          expect(meta).not.toHaveProperty('message')
          expect(meta).not.toHaveProperty('response')
          if (meta.provider === 'nvidia' || meta.provider === 'rule-based') {
            expect(typeof meta.durationMs).toBe('number')
            expect(meta.textLength).toBeGreaterThan(0)
          }
        }
      }
      // au moins un AI_CHAT_REQUEST a été audité avec le contrat 8I
      const any8I = page.items.some((i) => i.meta && JSON.parse(i.meta).provider)
      expect(any8I).toBe(true)
    } finally {
      await admin.ctx.close()
    }
  })

  test('4. ADMIN — clear history vide le localStorage de session', async ({ browser }) => {
    test.setTimeout(120_000)
    const admin = await loginAdmin(browser)
    try {
      await admin.page.goto('/gestion/assistant')
      await expect(admin.page.getByTestId('assistant-chat')).toBeVisible()
      await admin.page.getByLabel("Message à l'assistant").fill('Top 5 clients — e2e-8i')
      await admin.page.getByRole('button', { name: 'Envoyer le message' }).click()
      await expect(admin.page.getByTestId('assistant-turn-assistant')).toBeVisible({ timeout: 30_000 })

      // avant clear : l'historique existe
      const before = await admin.page.evaluate(() => localStorage.getItem('hpp_assistant_history'))
      expect(before).not.toBeNull()

      await admin.page.getByRole('button', { name: "Effacer l'historique de la conversation" }).click()
      const after = await admin.page.evaluate(() => localStorage.getItem('hpp_assistant_history'))
      expect(after).toBe('[]')
      await expect(admin.page.getByTestId('assistant-turn-user')).toHaveCount(0)
    } finally {
      await admin.ctx.close()
    }
  })
})
