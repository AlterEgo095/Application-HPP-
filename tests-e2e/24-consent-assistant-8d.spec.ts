/**
 * Phase 8D — Spec e2e « Consentements + tracking + Assistant IA » (6 tests).
 *
 * Périmètre (D-P8D-1/2/3/4/5/6=A) :
 *   1. CLIENT  — /portail/profile/consent : wizard 4 finalités, aucun pré-coché,
 *      « Tout accepter » → 4 consentements Actif (POST /consent/accept-all).
 *   2. CLIENT  — /portail/profile : section « Données collectées » à ZÉRO
 *      (0 session, pas d'appareil, pas de position) + bouton « Effacer mes données ».
 *   3. CLIENT  — toggle revoke GEOLOCATION → badge « Révoqué le … » + switch off,
 *      les 3 autres finalités restent Actif (DELETE /consent/GEOLOCATION).
 *   4. ADMIN   — /gestion/assistant : chat + 5 suggestions + bulle user/assistant
 *      (réponse = fallback rule-based, comportement dev attendu sans SDK réel).
 *   5. COMMERCIAL (storageState partagé) — sonde GET 200 + POST 200 fallback
 *      rule-based + chat utilisable dans l'UI.
 *   6. OPERATIONS (session dédiée) — sonde GET 403 + écran « Accès réservé »
 *      (guard réel : sonde du composant AssistantChat → EmptyState).
 *
 * Sessions (jamais de ré-enrôlement TOTP) :
 * - CLIENT  : user de test e2e-client-b@test.hpph.net (seed_b.mjs, OTHER_CLIENT),
 *   auto-réparé en base si absent/inactif (pattern ensureAdminUser de helpers-p75 :
 *   upsert Prisma idempotent — CLIENT n'a PAS de TOTP). Login API /api/auth/portail/login.
 * - ADMIN   : helpers-p75.loginAdmin (secret TOTP FIXE admin-e2e@hpph.net).
 * - OPERATIONS : user dédié e2e-8d-ops@hpph.net maintenu en base avec un secret
 *   TOTP FIXE (même mécanique que l'ADMIN) — un staff fraîchement créé déclencherait
 *   l'enrôlement (pas de session), d'où le seed direct.
 * - COMMERCIAL : storageState partagé .auth/staff.json (fixtures par défaut).
 *
 * Déterminisme tracking (NB de la tâche) : le tracking 8D-2 ne s'exécute que si
 * hasConsent() (côté serveur) — AVANT le login CLIENT on supprime les lignes
 * UserConsent + reset des champs tracking (Prisma). Le fire-and-forget du login
 * devient un no-op serveur → « Données collectées » est déterministe à zéro,
 * sans dépendre de l'UA du contexte Playwright. Aucune valeur de tracking n'est
 * assertée (seulement l'absence/le compteur zéro).
 */
import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { generateSync } from 'otplib'
import { BASE, EMPTY_STATE, ensureAdminUser, loginAdmin } from './helpers-p75'

// ---------- Identités de test ----------

/** CLIENT portail de test (seed_b.mjs) — credentials seedés, jamais mutés si sains. */
const CLIENT_E2E = { email: 'e2e-client-b@test.hpph.net', password: 'E2eB!2026x' }

/** OPERATIONS dédié 8D — secret TOTP FIXE (32 chars base32), posé idempotemment. */
const OPS_E2E = {
  email: 'e2e-8d-ops@hpph.net',
  password: 'HppE2EOps2026!',
  name: 'E2E 8D Operations',
  totpSecret: 'OPS7Y3DPEHPK3PXPJBSWY3DPEHPK3PXP',
}

const CONSENT_TYPES = ['DEVICE_INFO', 'GEOLOCATION', 'WHATSAPP', 'ANALYTICS'] as const

// ---------- Accès DB (pattern helpers-p75 : import dynamique) ----------

async function prisma() {
  const { PrismaClient } = await import('@prisma/client')
  return new PrismaClient()
}

/** CLIENT de test : sain → inchangé ; sinon réparation idempotente (client ACTIF + user actif). */
async function ensureClientUser(): Promise<string> {
  const bcrypt = (await import('bcryptjs')).default
  const db = await prisma()
  try {
    const user = await db.user.findUnique({ where: { email: CLIENT_E2E.email }, include: { client: true } })
    if (user && user.role === 'CLIENT' && user.isActive && user.client && user.client.status === 'ACTIVE') {
      return user.id
    }
    // réparation : client portail ACTIF (sans email unique → 0 collision) + user relié
    let host = await db.client.findFirst({ where: { name: 'E2E 8D Client', status: 'ACTIVE' } })
    if (!host) host = await db.client.create({ data: { name: 'E2E 8D Client', status: 'ACTIVE', source: 'STAFF' } })
    const hash = await bcrypt.hash(CLIENT_E2E.password, 10)
    const fixed = await db.user.upsert({
      where: { email: CLIENT_E2E.email },
      update: { passwordHash: hash, role: 'CLIENT', isActive: true, tokenVersion: 0, clientId: host.id },
      create: { email: CLIENT_E2E.email, passwordHash: hash, name: 'E2E Client B', role: 'CLIENT', clientId: host.id },
    })
    return fixed.id
  } finally {
    await db.$disconnect()
  }
}

/**
 * État VIERGE déterministe (jamais décidé) : supprime les 4 lignes UserConsent
 * + purge les champs tracking du user. À appeler AVANT tout login API : le
 * fire-and-forget de /api/auth/portail/login (collectDeviceInfo/trackSession)
 * lit hasConsent() côté serveur → no-op sans lignes → zéro race.
 */
async function resetClientVirginState(userId: string) {
  const db = await prisma()
  try {
    await db.userConsent.deleteMany({ where: { userId } })
    await db.user.update({
      where: { id: userId },
      data: {
        deviceModel: null,
        deviceOs: null,
        lastKnownLocation: null,
        whatsappNumber: null,
        analyticsSessionCount: 0,
        analyticsLastActionAt: null,
      },
    })
  } finally {
    await db.$disconnect()
  }
}

/** OPERATIONS 8D : upsert idempotent avec secret TOTP FIXE (jamais ré-enrôlé). */
async function ensureOpsUser() {
  const bcrypt = (await import('bcryptjs')).default
  const db = await prisma()
  try {
    const hash = await bcrypt.hash(OPS_E2E.password, 10)
    await db.user.upsert({
      where: { email: OPS_E2E.email },
      update: { passwordHash: hash, role: 'OPERATIONS', isActive: true, totpSecret: OPS_E2E.totpSecret, tokenVersion: 0 },
      create: { email: OPS_E2E.email, passwordHash: hash, name: OPS_E2E.name, role: 'OPERATIONS', totpSecret: OPS_E2E.totpSecret },
    })
  } finally {
    await db.$disconnect()
  }
}

/** Login OPERATIONS par API (code TOTP du secret FIXE — retry frontière 31 s). */
async function loginOps(browser: Browser): Promise<{ request: APIRequestContext; ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE, viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
  const post = () =>
    ctx.request.post('/api/auth/gestion/login', {
      data: { email: OPS_E2E.email, password: OPS_E2E.password, totpCode: generateSync({ secret: OPS_E2E.totpSecret }) },
    })
  let res = await post()
  if (!res.ok()) {
    await new Promise((r) => setTimeout(r, 31_000))
    res = await post()
    if (!res.ok()) throw new Error(`login OPERATIONS → ${res.status()} ${await res.text()}`)
  }
  return { request: ctx.request, ctx, page: await ctx.newPage() }
}

// ---------- Suite (36 tests baseline + 6) ----------

// Rate limit login porté à 30/min + ADMIN prêt (idempotent, pattern specs 07-11).
test.beforeAll(async () => {
  await ensureAdminUser()
})

test.describe.serial('8D CLIENT — consentements granulaires + transparence', () => {
  let clientUserId = ''
  let clientCtx: BrowserContext | null = null
  let clientPage: Page | null = null
  let clientRequest: APIRequestContext | null = null

  test.beforeAll(async ({ browser }) => {
    clientUserId = await ensureClientUser()
    // État vierge AVANT le login → tracking du login = no-op serveur (hasConsent).
    await resetClientVirginState(clientUserId)
    const ctx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE, viewport: { width: 390, height: 844 }, locale: 'fr-FR' })
    const res = await ctx.request.post('/api/auth/portail/login', {
      data: { email: CLIENT_E2E.email, password: CLIENT_E2E.password },
    })
    if (!res.ok()) throw new Error(`login CLIENT portail → ${res.status()} ${await res.text()}`)
    // Filet : vérifie l'état zéro après le fire-and-forget du login.
    const d = (await (await ctx.request.get('/api/portail/profile/data')).json()) as {
      device: unknown
      location: unknown
      whatsapp: unknown
      analytics: { sessionCount: number }
    }
    if (d.device !== null || d.location !== null || d.whatsapp !== null || d.analytics.sessionCount !== 0) {
      await resetClientVirginState(clientUserId)
    }
    clientCtx = ctx
    clientPage = await ctx.newPage()
    clientRequest = ctx.request
  })

  test.afterAll(async () => {
    // Cleanup : effacement API (droit à l'effacement total) puis reset vierge.
    try {
      if (clientRequest) await clientRequest.delete('/api/portail/profile/data')
    } catch {
      // session déjà fermée — le reset Prisma ci-dessous reste authoritaire
    }
    try {
      if (clientUserId) await resetClientVirginState(clientUserId)
    } finally {
      await clientCtx?.close()
    }
  })

  test('1. CLIENT — wizard consentement : 4 finalités, aucun pré-coché, « Tout accepter » → 4 Actif', async () => {
    // Retry-safe : retour à l'état « jamais décidé » avant les asserts initiaux
    // (un retry relance le corps du test sans beforeAll → idempotent).
    await resetClientVirginState(clientUserId)
    const page = clientPage!
    await page.goto('/portail/profile/consent?wizard=1')

    // Page wizard réelle + bandeau d'accueil (?wizard=1)
    await expect(page.locator('[data-hpp-consent-page]')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Consentements & données personnelles' })).toBeVisible()
    await expect(page.getByText('Bienvenue !')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Passer' })).toBeVisible()

    // Les 4 finalités — switches réels (id consent-<TYPE>) + labels
    for (const t of CONSENT_TYPES) {
      await expect(page.locator(`#consent-${t}`)).toBeVisible()
      await expect(page.locator(`label[for="consent-${t}"]`)).toBeVisible()
      await expect(page.locator(`#consent-${t}`)).toHaveAttribute('data-state', 'unchecked')
    }
    await expect(page.locator('label[for="consent-DEVICE_INFO"]')).toContainText('appareil')
    await expect(page.locator('label[for="consent-GEOLOCATION"]')).toHaveText('Localisation')
    await expect(page.locator('label[for="consent-WHATSAPP"]')).toContainText('WhatsApp')
    await expect(page.locator('label[for="consent-ANALYTICS"]')).toContainText('utilisation')

    // Aucun pré-coché : 4 badges « Non consenti » (jamais décidé)
    await expect(page.locator('[data-slot="badge"]')).toHaveCount(4)
    await expect(page.locator('[data-slot="badge"]').filter({ hasText: 'Non consenti' })).toHaveCount(4)
    await expect(page.getByText(/Texte de consentement \(version 1\.0\)/)).toBeVisible()

    // « Tout accepter » → POST /api/portail/profile/consent/accept-all → 4 × Actif
    await expect(page.getByRole('button', { name: 'Tout refuser' })).toBeVisible()
    await page.getByRole('button', { name: 'Tout accepter' }).click()
    await expect(page.locator('[data-slot="badge"]').filter({ hasText: 'Actif' })).toHaveCount(4)
    for (const t of CONSENT_TYPES) {
      await expect(page.locator(`#consent-${t}`)).toHaveAttribute('data-state', 'checked')
    }
  })

  test('2. CLIENT — /portail/profile : section « Données collectées » à zéro + effacement disponible', async () => {
    const page = clientPage!
    await page.goto('/portail/profile')
    const section = page.getByTestId('collected-data-section')
    await expect(section).toBeVisible()
    // exact:true → uniquement le <h2> (le paragraphe « …données collectées (appareil… » est plus long)
    await expect(section.getByText('Données collectées', { exact: true })).toBeVisible()

    // Données chargées → compteur ANALYTICS à zéro (login unique AVANT consentement)
    const analytics = page.getByTestId('collected-analytics')
    await expect(analytics).toBeVisible()
    await expect(analytics).toContainText('0 session')
    await expect(analytics).toContainText('aucune activité enregistrée')

    // Aucune donnée appareil/géoloc (assert d'ABSENCE — jamais de valeur UA-dépendante)
    await expect(page.getByTestId('collected-device')).toHaveCount(0)
    await expect(page.getByTestId('collected-location')).toHaveCount(0)
    await expect(page.getByTestId('collected-whatsapp')).toContainText('WhatsApp')

    // Droit à l'effacement total présent (D-P8D-4)
    await expect(page.getByRole('button', { name: 'Effacer mes données' })).toBeVisible()
  })

  test('3. CLIENT — toggle revoke GEOLOCATION → statut « Révoqué » horodaté, 3 finalités restent Actif', async () => {
    const page = clientPage!
    // Idempotent (retry-safe) : garantit GEOLOCATION accordé avant le toggle UI.
    const grant = await clientRequest!.post('/api/portail/profile/consent/GEOLOCATION')
    expect(grant.status()).toBe(200)

    await page.goto('/portail/profile/consent')
    const geo = page.locator('#consent-GEOLOCATION')
    await expect(geo).toBeVisible()
    await expect(geo).toHaveAttribute('data-state', 'checked')

    // Toggle OFF → DELETE /api/portail/profile/consent/GEOLOCATION (purge async)
    await geo.click()
    await expect(geo).toHaveAttribute('data-state', 'unchecked')
    const geoRow = page
      .locator('div.flex.items-start.justify-between')
      .filter({ has: page.locator('label[for="consent-GEOLOCATION"]') })
    await expect(geoRow.locator('[data-slot="badge"]')).toContainText('Révoqué')

    // Les 3 autres finalités restent Actif
    await expect(page.locator('[data-slot="badge"]').filter({ hasText: 'Actif' })).toHaveCount(3)
  })
})

test.describe('8D Staff — Assistant IA RBAC', () => {
  test('4. ADMIN — /gestion/assistant : chat + 5 suggestions + bulle de réponse (fallback rule-based dev)', async ({ browser }) => {
    test.setTimeout(90_000) // frontière TOTP possible (retry 31 s dans loginAdmin)
    const admin = await loginAdmin(browser)
    try {
      await admin.page.goto('/gestion/assistant')
      const chat = admin.page.getByTestId('assistant-chat')
      await expect(chat).toBeVisible()

      // Sonde GET 200 → suggestions du serveur rendues (5 boutons ≥44px)
      const suggestions = admin.page.getByTestId('assistant-suggestions')
      await expect(suggestions).toBeVisible()
      await expect(suggestions.locator('button')).toHaveCount(5)

      // Envoi d'un message (textarea aria-label réelle)
      await admin.page.getByLabel("Message à l'assistant").fill('Résumé du jour — e2e-8d')
      await admin.page.getByRole('button', { name: 'Envoyer le message' }).click()
      await expect(admin.page.getByTestId('assistant-turn-user')).toBeVisible()
      await expect(admin.page.getByTestId('assistant-turn-user')).toContainText('Résumé du jour — e2e-8d')

      // Réponse affichée (fallback rule-based en dev — SDK réel jamais requis)
      await expect(admin.page.getByTestId('assistant-turn-assistant')).toBeVisible()
      await expect(admin.page.getByTestId('assistant-turn-assistant')).not.toHaveText('')
      await expect(admin.page.getByTestId('assistant-busy')).toHaveCount(0)
    } finally {
      await admin.ctx.close()
    }
  })

  test('5. COMMERCIAL (storageState partagé) — assistant 200 : sonde GET + POST fallback rule-based + UI', async ({ page, request }) => {
    // Sonde RBAC (celle du composant) : ADMIN + COMMERCIAL → 200
    const probe = await request.get('/api/gestion/assistant/chat')
    expect(probe.status()).toBe(200)
    const probeBody = (await probe.json()) as { ok: boolean; suggestions: string[] }
    expect(probeBody.ok).toBe(true)
    expect(probeBody.suggestions.length).toBeGreaterThan(0)

    // Chat utilisable : POST 200, réponse non vide. Le contrat fallback
    // (D-P8D-5) dépend de l'environnement : sandbox AVEC SDK réel →
    // iaAvailable:true / fallbackUsed:false ; dev sans SDK → fallback.
    // On assert donc le contrat d'API (200 + réponse + suggestions), pas la
    // valeur exacte du fallback — les valeurs exactes sont couvertes en unitaire.
    const post = await request.post('/api/gestion/assistant/chat', {
      data: { message: 'Résumé du jour (e2e-8d)' },
    })
    expect(post.status()).toBe(200)
    const body = (await post.json()) as { response: string; suggestions: string[]; fallbackUsed: boolean; iaAvailable: boolean }
    expect(body.response.length).toBeGreaterThan(0)
    expect(typeof body.fallbackUsed).toBe('boolean')
    expect(typeof body.iaAvailable).toBe('boolean')
    expect(body.suggestions.length).toBe(5)

    // L'UI COMMERCIAL rend bien le chat
    await page.goto('/gestion/assistant')
    await expect(page.getByTestId('assistant-chat')).toBeVisible()
    await expect(page.getByTestId('assistant-suggestions')).toBeVisible()
  })

  test('6. OPERATIONS (session dédiée) — /gestion/assistant : sonde 403 + écran « Accès réservé »', async ({ browser }) => {
    test.setTimeout(90_000) // frontière TOTP possible (retry 31 s)
    await ensureOpsUser()
    const ops = await loginOps(browser)
    try {
      // Guard API réel : withGestion(['ADMIN','COMMERCIAL']) → 403
      const probe = await ops.request.get('/api/gestion/assistant/chat')
      expect(probe.status()).toBe(403)

      // Guard UI réel : la sonde du composant échoue → EmptyState (chat absent)
      await ops.page.goto('/gestion/assistant')
      await expect(ops.page.getByText('Accès réservé')).toBeVisible()
      await expect(ops.page.getByText(/ADMIN et COMMERCIAL uniquement/)).toBeVisible()
      await expect(ops.page.getByTestId('assistant-chat')).toHaveCount(0)
    } finally {
      await ops.ctx.close()
    }
  })
})
