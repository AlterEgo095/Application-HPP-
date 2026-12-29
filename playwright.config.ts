import { defineConfig } from '@playwright/test'
import path from 'path'

const STORAGE = path.resolve(__dirname, '.auth/staff.json')

/**
 * Playwright Phase 2 — 12 scénarios §9.2 contre le serveur dev local.
 * Discipline Prove-It : tous les checks passent par les data-hpp-* du DOM.
 * Login unique en globalSetup (rate limit 5/min) → storageState partagé.
 */
export default defineConfig({
  testDir: path.join(__dirname, 'tests-e2e'),
  // E2E_SKIP_GLOBAL=1 : bypass du login UI global (specs API-pures comme la
  // matrice RBAC qui gèrent leurs propres sessions + la page login animée).
  globalSetup: process.env.E2E_SKIP_GLOBAL ? undefined : path.join(__dirname, 'tests-e2e/global-setup.ts'),
  timeout: 60000,
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3000',
    viewport: { width: 390, height: 844 },
    locale: 'fr-FR',
    storageState: STORAGE,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'mobile-chromium',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        storageState: STORAGE,
      },
    },
  ],
  webServer: {
    command: 'bun run dev',
    url: 'http://localhost:3000/api/health',
    reuseExistingServer: true,
    timeout: 120000,
  },
})
