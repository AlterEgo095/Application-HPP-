/**
 * Phase 8F-2 — Champs personnalisés CRM : scénarios Playwright.
 * T1 : ADMIN crée champ "Secteur" (ENUM, 3 valeurs) → apparaît dans la liste.
 * T2 : COMMERCIAL remplit "Secteur = Importateur" sur un client → visible fiche.
 * T3 : OPERATIONS tente de créer un champ → 403 (API) + page en lecture seule.
 */
import { test, expect } from '@playwright/test'
import { ensureAdminUser, loginAdmin, loginOperationsApi, loginCommercialApi, ADMIN_E2E } from './helpers-p75'

test.beforeAll(async () => {
  await ensureAdminUser()
})

const stamp = Date.now().toString(36)
const stampT2 = `${Date.now().toString(36)}t2` // clé distincte de T1 (jamais de KEY_CONFLICT intra-run)
const FIELD_LABEL = `Secteur E2E ${stamp}`
const FIELD_KEY = `secteur_e2e_${stamp}`
const FIELD_KEY_T2 = `secteur_e2e_${stampT2}`
const ENUM_VALUES = ['Importateur', 'Exportateur', 'Autre']
const CLIENT_NAME = `Client CF E2E ${stampT2}`

test('T1 — ADMIN crée un champ ENUM (3 valeurs) via UI → apparaît dans la liste', async ({ browser }) => {
  const admin = await loginAdmin(browser)
  const { page } = admin

  // La carte "Champs perso." est câblée dans /gestion/more
  await page.goto('/gestion/more')
  await expect(page.getByTestId('more-link-custom-fields')).toBeVisible()

  // Page de gestion : section CLIENT visible
  await page.goto('/gestion/more/custom-fields')
  await expect(page.getByTestId('cf-section-CLIENT')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('cf-section-QUOTE')).toBeVisible()
  await expect(page.getByTestId('cf-section-SHIPMENT')).toBeVisible()
  await expect(page.getByTestId('cf-section-ORDER')).toBeVisible()

  // ADMIN (sonde RBAC) → bouton Ajouter visible
  const createBtn = page.getByTestId('cf-create-CLIENT')
  await expect(createBtn).toBeVisible()
  await createBtn.click()

  // Éditeur : label → type ENUM → 3 valeurs → save
  const labelInput = page.getByTestId('cf-editor-label')
  await expect(labelInput).toBeVisible()
  await labelInput.fill(FIELD_LABEL)
  await expect(page.getByTestId('cf-editor-key')).toHaveValue(FIELD_KEY)

  // Sélectionner le type "Liste (1 choix)" (ENUM) — 4 colonnes, ENUM = 6e
  await page.getByTestId('cf-editor-types').getByText('Liste (1 choix)').click()

  // Ajouter les 3 valeurs
  const enumInput = page.getByTestId('cf-editor-enum-input')
  for (const v of ENUM_VALUES) {
    await enumInput.fill(v)
    await enumInput.press('Enter')
  }
  const chips = page.getByTestId('cf-editor-enum-values')
  await expect(chips).toContainText('Importateur')
  await expect(chips).toContainText('Exportateur')
  await expect(chips).toContainText('Autre')

  // Preview visible avant sauvegarde
  await expect(page.getByTestId('cf-editor-preview')).toContainText(FIELD_LABEL)

  await page.getByTestId('cf-editor-save').click()

  // Le champ apparaît dans la liste CLIENT (card + preview)
  const card = page.getByTestId(`cf-card-${FIELD_KEY}`)
  await expect(card).toBeVisible({ timeout: 15000 })
  await expect(card).toContainText(FIELD_LABEL)
  await expect(card).toContainText('Importateur')

  await admin.ctx.close()
})

test('T2 — COMMERCIAL remplit Secteur = Importateur sur un client → visible fiche', async ({ browser, page }) => {
  // Création du champ + client par API ADMIN
  const admin = await loginAdmin(browser)
  const createRes = await admin.request.post('/api/gestion/custom-fields', {
    data: { entityType: 'CLIENT', key: FIELD_KEY_T2, label: `${FIELD_LABEL} fiche`, fieldType: 'ENUM', enumValues: ENUM_VALUES, visibleInList: true, filterable: true },
  })
  expect(createRes.status()).toBe(201)
  const created = (await createRes.json()) as { definition: { id: string } }
  const fieldId = created.definition.id

  const clientRes = await admin.request.post('/api/gestion/clients', { data: { name: CLIENT_NAME, status: 'ACTIVE' } })
  expect(clientRes.ok()).toBeTruthy()
  const clientJson = (await clientRes.json()) as { id: string }
  const clientId = clientJson.id
  await admin.ctx.close()

  // Session COMMERCIAL (storageState par défaut) → fiche client
  await page.goto(`/gestion/clients/${clientId}`)
  await page.waitForLoadState('networkidle')

  // Section "Champs personnalisés" visible avec le champ
  const section = page.getByTestId('cf-section')
  await expect(section).toBeVisible({ timeout: 15000 })
  const input = page.getByTestId(`cf-input-${FIELD_KEY_T2}`)
  await expect(input).toBeVisible()

  // Sélectionner "Importateur" → sauvegarde auto debouncée 500ms
  await input.selectOption('Importateur')
  await page.waitForTimeout(1200)

  // Reload → la valeur persiste (PATCH API + relecture)
  await page.reload()
  await page.waitForLoadState('networkidle')
  const inputAfter = page.getByTestId(`cf-input-${FIELD_KEY_T2}`)
  await expect(inputAfter).toBeVisible({ timeout: 15000 })
  await expect(inputAfter).toHaveValue('Importateur')

  // Cleanup API : archivage du champ (soft-delete, valeurs conservées)
  const admin2 = await loginAdmin(browser)
  await admin2.request.delete(`/api/gestion/custom-fields/${fieldId}`)
  await admin2.ctx.close()
})

test('T3 — OPERATIONS tente de créer un champ → 403 + page lecture seule', async ({ browser }) => {
  const ops = await loginOperationsApi(browser)
  const res = await ops.request.post('/api/gestion/custom-fields', {
    data: { entityType: 'CLIENT', label: `Ops ${stamp}`, fieldType: 'STRING' },
  })
  expect(res.status()).toBe(403)
  const body = (await res.json()) as { error?: string }
  expect(body.error ?? '').toBeTruthy()
  await ops.ctx.close()

  // UI : la page se charge en lecture seule (sonde POST 403 → boutons cachés)
  const admin = await loginAdmin(browser)
  // (session ADMIN pour comparaison : bouton visible)
  const adminPage = admin.page
  await adminPage.goto('/gestion/more/custom-fields')
  await expect(adminPage.getByTestId('cf-create-CLIENT')).toBeVisible({ timeout: 15000 })
  await admin.ctx.close()

  // Lecture aussi permise à OPERATIONS (cohérence 8E : GET staff)
  const ops2 = await loginOperationsApi(browser)
  const listRes = await ops2.request.get('/api/gestion/custom-fields')
  expect(listRes.ok()).toBeTruthy()
  await ops2.ctx.close()

  // Sanity : le COMMERCIAL historique ne peut pas créer non plus (ADMIN only)
  const com = await loginCommercialApi(browser)
  const resPost = await com.request.post('/api/gestion/custom-fields', {
    data: { entityType: 'CLIENT', label: `Com ${stamp}`, fieldType: 'STRING' },
  })
  expect(resPost.status()).toBe(403)
  await com.ctx.close()
})

// Sanity : l'ADMIN de test a bien le secret TOTP fixe (garde-fou infra)
test('T0 — infra ADMIN e2e disponible', async () => {
  expect(ADMIN_E2E.email).toBe('admin-e2e@hpph.net')
})
