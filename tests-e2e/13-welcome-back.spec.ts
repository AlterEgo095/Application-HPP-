/**
 * Phase 8C — Welcome Back (4 scénarios §8C-3, Option A localStorage).
 * 1. < 24h → toast "Bon retour" + ResumeCard (dernière page + action)
 * 2. 24h-7j → toast "Nouvelles activités : N notifications"
 * 3. Dismiss respecté pour toute la session (reload → plus rien)
 * 4. > 7j → strictement rien
 * Aucun PII : uniquement lastPage/lastAction/timestamp/dismissedAt.
 */
import { test, expect } from '@playwright/test'

type WBEntry = { lastPage: string; lastAction: string; timestamp: number; dismissedAt: number | null }

/** Seed localStorage AVANT le chargement de la page (addInitScript). */
function seedEntry(entry: WBEntry) {
  return [
    `window.localStorage.setItem('hpp_welcome_back', JSON.stringify(${JSON.stringify(entry)}))`,
    `window.sessionStorage.removeItem('hpp_welcome_back_dismissed')`,
  ].join('\n')
}

const H = 3_600_000
const D = 86_400_000

test.describe('Phase 8C — Welcome Back', () => {
  test('W1 — < 24h : toast "Bon retour" + ResumeCard', async ({ page }) => {
    await page.addInitScript(seedEntry({
      lastPage: '/gestion/clients',
      lastAction: 'Gestion clients',
      timestamp: Date.now() - 2 * H,
      dismissedAt: null,
    }))
    await page.goto('/gestion/dashboard')

    await expect(page.getByTestId('wb-toast')).toBeVisible({ timeout: 10000 })
    await expect(page.getByTestId('wb-toast')).toContainText('Bon retour')
    await expect(page.getByTestId('wb-toast')).toContainText('Gestion clients')
    await expect(page.getByTestId('wb-resume-card')).toBeVisible()
    await expect(page.getByTestId('wb-resume-card')).toContainText('/gestion/clients')
  })

  test('W2 — 24h-7j : toast "Nouvelles activités : N notifications"', async ({ page }) => {
    await page.addInitScript(seedEntry({
      lastPage: '/portail/shipments',
      lastAction: 'Consultation expédition',
      timestamp: Date.now() - 3 * D,
      dismissedAt: null,
    }))
    await page.goto('/gestion/dashboard')

    await expect(page.getByTestId('wb-toast')).toBeVisible({ timeout: 10000 })
    await expect(page.getByTestId('wb-toast')).toContainText('Nouvelles activités')
    await expect(page.getByTestId('wb-toast')).toContainText('notification')
    await expect(page.getByTestId('wb-resume-card')).toBeVisible()
    // aucun PII : le toast n'affiche ni email ni nom
    await expect(page.getByTestId('wb-toast')).not.toContainText('@')
  })

  test('W3 — dismiss respecté : plus de toast après rechargement (même session)', async ({ page }) => {
    await page.addInitScript(seedEntry({
      lastPage: '/gestion/quotes',
      lastAction: 'Gestion devis',
      timestamp: Date.now() - 2 * H,
      dismissedAt: null,
    }))
    await page.goto('/gestion/dashboard')
    await expect(page.getByTestId('wb-resume-card')).toBeVisible({ timeout: 10000 })

    // Dismiss → sessionStorage flag
    await page.getByTestId('wb-dismiss').click()
    await expect(page.getByTestId('wb-resume-card')).toBeHidden()
    await expect(page.getByTestId('wb-toast')).toBeHidden()

    // Reload : sessionStorage survit → aucun toast, aucune carte
    await page.reload()
    await expect(page.getByTestId('wb-toast')).toBeHidden()
    await expect(page.getByTestId('wb-resume-card')).toBeHidden()
  })

  test('W4 — > 7j : strictement rien', async ({ page }) => {
    await page.addInitScript(seedEntry({
      lastPage: '/gestion/invoices',
      lastAction: 'Gestion factures',
      timestamp: Date.now() - 8 * D,
      dismissedAt: null,
    }))
    await page.goto('/gestion/dashboard')

    await expect(page.getByTestId('wb-toast')).toBeHidden()
    await expect(page.getByTestId('wb-resume-card')).toBeHidden()
  })
})
