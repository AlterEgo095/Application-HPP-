/**
 * Phase 8H-2 — Calendrier in-app (FollowUp + MassMessage MEETING).
 *
 * Scénarios (≥ 3 requis) :
 * 1. Wiring + rendu : /gestion/more → carte « Calendrier » → /gestion/calendar
 *    → événements groupés par jour ; tâche et réunion seedées visibles.
 * 2. ADMIN crée un FollowUp avec dueAt → visible dans le calendrier (badge).
 * 3. ADMIN : MassMessage MEETING avec meetingAt (seed Prisma — l'API/UI 8C
 *    n'existe pas encore, cf. PHASE_8H_AUDIT §2.2) → visible dans le calendrier.
 * 4. Filtre type=Réunions → seuls les MEETING visibles.
 * 5. Garde API : range > 90 jours → 400 RANGE_TOO_LARGE.
 *
 * Robustesse :
 * - Session ADMIN (TOTP déterministe — helpers-p75).
 * - Artefacts purgés par PRÉFIXE (re-runs) puis seedés suffixés STAMP.
 * - clientId re-dérivé depuis la DB si le worker est recréé (retry — le
 *   state du describe est perdu, cf. INC-8D2-4 sessions closes).
 * - Assertions par .filter({ hasText: TITRE }) — jamais .first() nu (des
 *   followups d'autres specs coexistent dans la fenêtre 7 jours).
 */
import { test, expect } from '@playwright/test'
import { ensureAdminUser, loginAdmin } from './helpers-p75'
import { authedRequest } from './helpers'

const STAMP = Date.now()
const FU_TITLE = `Suivi calendrier e2e ${STAMP}`
const FU_UI_TITLE = `Tâche UI calendrier e2e ${STAMP}`
const MEETING_TITLE = `Réunion e2e 8H2 ${STAMP}`
const CLIENT_EMAIL = `cale2e-${STAMP}@example.com`

let clientId = ''

const prisma = async () => {
  const { PrismaClient } = await import('@prisma/client')
  return new PrismaClient()
}

/** Purge TOUS les artefacts e2e calendrier (préfixes — re-runs inclus). */
async function cleanupSeed(): Promise<void> {
  const db = await prisma()
  try {
    await db.massMessage.deleteMany({ where: { reference: { startsWith: 'MSG-E2E-' } } })
    await db.followUp.deleteMany({ where: { title: { startsWith: 'Suivi calendrier e2e' } } })
    await db.followUp.deleteMany({ where: { title: { startsWith: 'Tâche UI calendrier e2e' } } })
    await db.client.deleteMany({ where: { email: { startsWith: 'cale2e-' } } })
  } finally {
    await db.$disconnect()
  }
}

/** Re-dérive clientId depuis la DB (worker recréé après crash — retries). */
async function ensureClientId(): Promise<string> {
  if (clientId) return clientId
  const db = await prisma()
  try {
    const c = await db.client.findFirst({ where: { email: CLIENT_EMAIL }, select: { id: true } })
    clientId = c?.id ?? ''
  } finally {
    await db.$disconnect()
  }
  return clientId
}

/** Seed MassMessage MEETING via Prisma (UI/API 8C absente — documenté).
 *  Upsert par référence → idempotent (re-seed sans violer l'unique). */
async function seedMeeting(meetingAt: Date): Promise<void> {
  const db = await prisma()
  try {
    const admin = await db.user.findUnique({ where: { email: 'admin-e2e@hpph.net' }, select: { id: true } })
    await db.massMessage.upsert({
      where: { reference: `MSG-E2E-${STAMP}` },
      update: { meetingAt, title: MEETING_TITLE },
      create: {
        reference: `MSG-E2E-${STAMP}`,
        category: 'MEETING',
        title: MEETING_TITLE,
        content: 'Réunion de coordination e2e 8H-2',
        channels: '["IN_APP"]',
        targetType: 'ALL_STAFF',
        targetData: '{}',
        meetingAt,
        sentBy: admin?.id,
      },
    })
  } finally {
    await db.$disconnect()
  }
}

test.describe.serial('8H-2 — Calendrier in-app', () => {
  test.beforeAll(async () => {
    await ensureAdminUser()
    await cleanupSeed()
  })

  test.afterAll(async () => {
    await cleanupSeed()
  })

  test('8H2-0 préparation client via API (ADMIN)', async ({ browser }) => {
    const { request } = await loginAdmin(browser)
    await authedRequest(request)
    const res = await request.post('/api/gestion/clients', {
      data: { name: `Client Cal ${STAMP}`, email: CLIENT_EMAIL, phone: `+24381${STAMP % 100000000}` },
    })
    expect(res.status()).toBe(200)
    const body = (await res.json()) as { id: string }
    clientId = body.id
    expect(clientId).toBeTruthy()
  })

  test('8H2-1 wiring : /gestion/more → carte Calendrier → vue groupée par jour', async ({ browser }) => {
    const { page } = await loginAdmin(browser)
    const cid = await ensureClientId()
    expect(cid).toBeTruthy()
    // Seed : 1 tâche demain + 1 réunion dans 2 jours → groupe Demain visible
    const db = await prisma()
    try {
      const admin = await db.user.findUnique({ where: { email: 'admin-e2e@hpph.net' }, select: { id: true } })
      await db.followUp.create({
        data: { clientId: cid, assigneeId: admin!.id, title: FU_TITLE, dueAt: new Date(Date.now() + 24 * 3600_000), createdBy: admin!.id },
      })
    } finally {
      await db.$disconnect()
    }
    await seedMeeting(new Date(Date.now() + 2 * 24 * 3600_000))

    await page.goto('/gestion/more')
    await page.getByTestId('more-link-calendar').click()
    await page.waitForURL('**/gestion/calendar**')
    await expect(page.getByTestId('calendar-view')).toBeVisible()
    // Événements groupés par jour (≥ 1 groupe) — assertion PAR TITRE (des
    // followups d'autres specs coexistent dans la fenêtre 7 jours)
    await expect(page.getByTestId('calendar-day').first()).toBeVisible({ timeout: 15000 })
    await expect(page.locator('[data-testid="calendar-event"]').filter({ hasText: FU_TITLE })).toBeVisible()
    await expect(page.locator('[data-testid="calendar-event"]').filter({ hasText: MEETING_TITLE })).toBeVisible()
  })

  test('8H2-2 ADMIN crée un FollowUp avec dueAt → visible dans le calendrier', async ({ browser }) => {
    const { page, request } = await loginAdmin(browser)
    await authedRequest(request)
    const cid = await ensureClientId()
    expect(cid).toBeTruthy()
    await page.goto(`/gestion/clients/${cid}`)
    await page.getByRole('tab', { name: /Suivi/ }).click()
    await page.getByRole('button', { name: '+ Nouvelle tâche' }).click()
    await page.locator('input[maxlength="100"]').fill(FU_UI_TITLE)
    const due = new Date(Date.now() + 3 * 24 * 3600_000)
    const pad = (n: number) => String(n).padStart(2, '0')
    const local = `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T${pad(due.getHours())}:${pad(due.getMinutes())}`
    await page.locator('input[type="datetime-local"]').fill(local)
    // Sélectionne un assigné (premier bouton staff de la feuille)
    const staffBtn = page.locator('button:has-text("E2E Admin")').last()
    if (await staffBtn.count()) await staffBtn.click()
    await page.getByRole('button', { name: 'Créer', exact: true }).click()
    await page.waitForTimeout(2000)
    // → le calendrier reflète la tâche créée
    await page.goto('/gestion/calendar')
    await expect(page.getByTestId('calendar-view')).toBeVisible()
    const event = page.locator('[data-testid="calendar-event"]').filter({ hasText: FU_UI_TITLE }).first()
    await expect(event).toBeVisible({ timeout: 15000 })
    // badge « Tâche » présent (exact → évite le match sur le titre)
    await expect(event.getByText('Tâche', { exact: true })).toBeVisible()
  })

  test('8H2-3 MassMessage MEETING avec meetingAt → visible dans le calendrier', async ({ browser }) => {
    await seedMeeting(new Date(Date.now() + 4 * 24 * 3600_000))
    const { page } = await loginAdmin(browser)
    await page.goto('/gestion/calendar')
    await expect(page.getByTestId('calendar-view')).toBeVisible()
    const meeting = page.locator('[data-testid="calendar-event"]').filter({ hasText: MEETING_TITLE }).first()
    await expect(meeting).toBeVisible({ timeout: 15000 })
    // badge « Réunion » présent (exact → évite le match sur le titre)
    await expect(meeting.getByText('Réunion', { exact: true })).toBeVisible()
  })

  test('8H2-4 filtre type=Réunions → seuls les MEETING visibles', async ({ browser }) => {
    const { page } = await loginAdmin(browser)
    await page.goto('/gestion/calendar')
    await expect(page.getByTestId('calendar-view')).toBeVisible()
    await page.getByTestId('calendar-filter-btn').click()
    await expect(page.getByTestId('calendar-filter-sheet')).toBeVisible()
    await page.locator('[data-hpp-filter-type="MEETING"]').click()
    await page.getByRole('button', { name: 'Appliquer' }).click()
    await page.waitForTimeout(500)
    await expect(page.locator('[data-testid="calendar-event"][data-hpp-type="FOLLOWUP"]')).toHaveCount(0)
    await expect(page.locator('[data-testid="calendar-event"][data-hpp-type="MEETING"]').first()).toBeVisible()
  })

  test('8H2-5 garde API : range > 90 jours → 400 RANGE_TOO_LARGE', async ({ browser }) => {
    const { request } = await loginAdmin(browser)
    const from = new Date(Date.now() - 30 * 86400_000).toISOString()
    const to = new Date(Date.now() + 200 * 86400_000).toISOString()
    const res = await request.get(`/api/gestion/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
    expect(res.status()).toBe(400)
    expect((await res.json()).error).toBe('RANGE_TOO_LARGE')
    // Validation : dates non ISO → 400
    const bad = await request.get('/api/gestion/calendar?from=hier&to=demain')
    expect(bad.status()).toBe(400)
    // Fenêtre normale → 200 (verrouillage positif)
    const ok = await request.get(`/api/gestion/calendar?from=${encodeURIComponent(new Date().toISOString())}&to=${encodeURIComponent(new Date(Date.now() + 7 * 86400_000).toISOString())}`)
    expect(ok.status()).toBe(200)
    const body = (await ok.json()) as { events: unknown[] }
    expect(Array.isArray(body.events)).toBe(true)
  })
})
