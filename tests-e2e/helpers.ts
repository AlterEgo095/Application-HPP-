/**
 * Helpers Playwright Phase 2 — session staff + client API avec cookies.
 * Login COMMERCIAL (ADMIN exige TOTP en dev, hors périmètre e2e).
 */
import { type APIRequestContext, type Page } from '@playwright/test'

export const STAFF = { email: 'commercial@hpph.net', password: 'HppCommercial2026!' }

/** Avec storageState partagé, la session est déjà active — on vérifie simplement. */
export async function loginStaff(page: Page) {
  await page.goto('/gestion/dashboard')
  await page.waitForURL('**/gestion/**', { timeout: 20000 })
}

/** Vérifie que la session API (cookies via storageState) est active. */
export async function authedRequest(request: APIRequestContext) {
  const res = await request.get('/api/gestion/clients?limit=5')
  if (!res.ok()) throw new Error(`session API inactive: ${res.status()}`)
  return request
}

/** Crée un client directement via l'API (avec la session du contexte page). */
export async function apiCreateClient(request: APIRequestContext, data: { name: string; email?: string; phone?: string }) {
  const res = await request.post('/api/gestion/clients', { data })
  return res
}
