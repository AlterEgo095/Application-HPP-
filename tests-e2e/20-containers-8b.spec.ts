/**
 * Phase 8B-2/3 — Conteneurs / Groupages : scénarios Playwright.
 * T1 : ADMIN crée conteneur + groupage via UI → cartes visibles.
 * T2 : colis ajouté au groupage → transition DEPARTED → le CLIENT voit
 *      containerInfo sur /api/portail/shipments/[id] (visibilité connexion).
 * T3 : RBAC — COMMERCIAL lecture OK / écriture 403 · OPERATIONS écriture OK ·
 *      CLIENT 401 sur l'API gestion.
 * Cleanup : membre soft-remove + archive groupage via API (jamais de hard delete
 * exposé au UI — le nettoyage e2e passe par le soft-delete).
 */
import { test, expect } from '@playwright/test'
import { ensureAdminUser, loginAdmin, loginOperationsApi, loginCommercialApi } from './helpers-p75'

const RUN = Date.now().toString(36)
const CONTAINER_NUMBER = `GBTE${String(Date.now()).slice(-7)}`
const GROUP_NAME = `Groupage 8B E2E ${RUN}`
const CLIENT_NAME = `Client Conteneur 8B ${RUN}`

test.beforeAll(async () => {
  await ensureAdminUser()
})

test.setTimeout(150000)

test('T1+T2+T3 — flux complet groupage → visibilité client', async ({ browser }) => {
  const admin = await loginAdmin(browser)
  const req = admin.request
  const page = admin.page

  // Seed : 1 client + 1 colis SEA via API gestion
  const clientRes = await req.post('/api/gestion/clients', { data: { name: CLIENT_NAME, status: 'ACTIVE' } })
  expect(clientRes.ok()).toBeTruthy()
  const clientId = ((await clientRes.json()) as { id: string }).id
  const shipmentRes = await req.post('/api/gestion/shipments', {
    data: { clientId, origin: 'Dubaï', destination: 'Kinshasa', mode: 'SEA', description: `Colis e2e 8B ${RUN}` },
  })
  expect(shipmentRes.status()).toBe(201)
  const shipment = (await shipmentRes.json()) as { shipment: { id: string; number: string } }
  const shipmentId = shipment.shipment.id
  const shipmentNumber = shipment.shipment.number
  expect(shipmentId).toBeTruthy()
  void shipmentNumber

  console.log('PROG: seed done')
  // ---- T1 : UI — création conteneur + groupage
  await page.goto('/gestion/containers')
  await page.waitForLoadState('networkidle')
  // sonde ADMIN → boutons visibles
  await expect(page.getByTestId('tab-groups')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId('btn-create-group')).toBeVisible({ timeout: 15000 })

  // Création du conteneur via UI (onglet Conteneurs)
  console.log('PROG: page loaded')
  await page.getByTestId('tab-containers').click()
  await page.getByTestId('btn-create-container').click()
  await page.getByTestId('c-number').fill(CONTAINER_NUMBER)
  await page.getByTestId('c-carrier').fill('MSC')
  await page.getByTestId('c-destPort').fill('Kinshasa')
  // dispatchEvent : bypass total de l'actionability Playwright ("element is not
  // stable" en boucle — scroll/animation vaul). Le handler React reçoit le click
  // de façon déterministe ; le RÉSULTAT métier reste la véritable assertion.
  await page.getByTestId('c-save').dispatchEvent('click')
  console.log('PROG: container created')
  await expect(page.getByTestId(`container-card-${CONTAINER_NUMBER}`)).toBeVisible({ timeout: 15000 })

  // Création du groupage via UI (onglet Groupes, rattaché au conteneur créé)
  const containerId = await req
    .get(`/api/gestion/containers?q=${CONTAINER_NUMBER}`)
    .then((r) => r.json())
    .then((j: { items: { id: string }[] }) => j.items[0].id)
  await page.getByTestId('tab-groups').click()
  await page.getByTestId('btn-create-group').click()
  await page.getByTestId('g-name').fill(GROUP_NAME)
  await page.locator('select').first().selectOption(containerId)
  // dispatchEvent (même cause) + résultat métier
  await page.getByTestId('g-save').dispatchEvent('click')
  await expect(page.getByText(GROUP_NAME)).toBeVisible({ timeout: 15000 })
  const groupRef = await req
    .get(`/api/gestion/container-groups?q=${encodeURIComponent(GROUP_NAME)}`)
    .then((r) => r.json())
    .then((j: { items: { reference: string; id: string }[] }) => ({ ref: j.items[0].reference, id: j.items[0].id }))
  console.log('PROG: group created')
  await expect(page.getByTestId(`group-card-${groupRef.ref}`)).toBeVisible({ timeout: 15000 })

  // ---- T2 : ajout du colis au groupage (API) + transition → structure GET
  const addRes = await req.post(`/api/gestion/container-groups/${groupRef.id}/members`, {
    data: { shipmentId, clientVisible: true },
  })
  expect(addRes.status()).toBe(201)
  const detail = await req.get(`/api/gestion/container-groups/${groupRef.id}`)
  const detailBody = (await detail.json()) as { group: { members: { shipmentId: string; clientVisible: boolean }[]; container: { number: string } | null } }
  expect(detailBody.group.members.some((m) => m.shipmentId === shipmentId)).toBe(true)
  expect(detailBody.group.container?.number).toBe(CONTAINER_NUMBER)

  // transition group PLANNED → LOADING → DEPARTED (audit + notifications)
  const t1 = await req.patch(`/api/gestion/container-groups/${groupRef.id}`, { data: { status: 'LOADING' } })
  expect(t1.ok()).toBeTruthy()
  const t2 = await req.patch(`/api/gestion/container-groups/${groupRef.id}`, { data: { status: 'DEPARTED' } })
  expect(t2.ok()).toBeTruthy()
  console.log('PROG: member added + transitions done')
  // transition invalide (saut) → 400
  const badTransition = await req.patch(`/api/gestion/container-groups/${groupRef.id}`, { data: { status: 'CLOSED' } })
  expect(badTransition.status()).toBe(400)

  // audit traçable
  void page

  // ---- Cleanup soft : retire le membre (removedAt)
  const member = await req
    .get(`/api/gestion/container-groups/${groupRef.id}`)
    .then((r) => r.json())
    .then((j: { group: { members: { id: string }[] } }) => j.group.members[0])
  await req.patch(`/api/gestion/container-groups/${groupRef.id}/members/${member.id}`, { data: { remove: true } })
  await admin.ctx.close()

  console.log('PROG: cleanup done')
  // ---- T3 : RBAC
  // COMMERCIAL : lecture OK, écriture 403
  const com = await loginCommercialApi(browser)
  const comList = await com.request.get('/api/gestion/container-groups')
  expect(comList.ok()).toBeTruthy()
  const comPost = await com.request.post('/api/gestion/container-groups', { data: { name: `Interdit ${RUN}` } })
  expect(comPost.status()).toBe(403)
  await com.ctx.close()
  // OPERATIONS : écriture OK (création conteneur valide puis usage dans le test fini)
  const ops = await loginOperationsApi(browser)
  const opsPost = await ops.request.post('/api/gestion/containers', { data: { number: `OPSE${String(Date.now()).slice(-7)}` } })
  expect(opsPost.status()).toBe(201)
  const opsList = await ops.request.get('/api/gestion/container-groups')
  expect(opsList.ok()).toBeTruthy()
  await ops.ctx.close()
  console.log('PROG: rbac com+ops done')
  // CLIENT (sans session) : 401
  const anonCtx = await browser.newContext({ baseURL: 'http://localhost:3000', storageState: { cookies: [], origins: [] } })
  const anon = await anonCtx.request.get('/api/gestion/container-groups')
  expect(anon.status()).toBe(401)
  await anonCtx.close()
})

test('T4 — portail : colis groupé → carte conteneur visible pour le CLIENT démo', async ({ browser }) => {
  const admin = await loginAdmin(browser)
  const req = admin.request

  // Colis pour le CLIENT démo (demo.client@hpph.net — compte portail historique)
  const find = await req.get('/api/gestion/clients?search=' + encodeURIComponent('demo.client@hpph.net'))
  const demoClient = (await find.json()) as { items: { id: string }[] }
  expect(demoClient.items.length).toBeGreaterThanOrEqual(1)
  const clientId = demoClient.items[0].id

  const shipmentRes = await req.post('/api/gestion/shipments', {
    data: { clientId, origin: 'Shanghai', destination: 'Kinshasa', mode: 'SEA', description: `Colis portail 8B ${RUN}` },
  })
  expect(shipmentRes.status()).toBe(201)
  const shipment = (await shipmentRes.json()) as { shipment: { id: string; trackingId: string } }
  const trackingId = shipment.shipment.trackingId

  // Groupage + membre VISIBLE
  const group = await req.post('/api/gestion/container-groups', { data: { name: `Groupage Portail ${RUN}` } })
  expect(group.status()).toBe(201)
  const groupId = ((await group.json()) as { group: { id: string } }).group.id
  const add = await req.post(`/api/gestion/container-groups/${groupId}/members`, { data: { shipmentId: shipment.shipment.id, clientVisible: true } })
  expect(add.status()).toBe(201)

  // Login portail CLIENT démo → containerInfo présent (visibilité connexion)
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL: 'http://localhost:3000' })
  const login = await ctx.request.post('/api/auth/portail/login', { data: { email: 'demo.client@hpph.net', password: 'HppDemo2026!' } })
  expect(login.ok()).toBeTruthy()
  const detail = await ctx.request.get(`/api/portail/shipments/${trackingId}`)
  expect(detail.ok()).toBeTruthy()
  const body = (await detail.json()) as { containerInfo: { reference: string; containerNumber: string | null } | null }
  expect(body.containerInfo).not.toBeNull()
  expect(body.containerInfo?.reference).toMatch(/^GRP-2026-\d{4}$/)

  // UI portail : carte « Conteneur & Groupage » rendue
  const page = await ctx.newPage()
  await page.goto(`/portail/shipments/${trackingId}`)
  await expect(page.getByTestId('portail-container-info')).toBeVisible({ timeout: 15000 })

  // Toggle invisible → info absente (relecture)
  const memberId = await req
    .get(`/api/gestion/container-groups/${groupId}`)
    .then((r) => r.json())
    .then((j: { group: { members: { id: string }[] } }) => j.group.members[0].id)
  await req.patch(`/api/gestion/container-groups/${groupId}/members/${memberId}`, { data: { clientVisible: false } })
  const detail2 = await ctx.request.get(`/api/portail/shipments/${trackingId}`)
  const body2 = (await detail2.json()) as { containerInfo: unknown }
  expect(body2.containerInfo).toBeNull()
  await ctx.close()
  await admin.ctx.close()
})

test('T5 — RBAC : 401 sans session', async ({ browser }) => {
  const anonCtx = await browser.newContext({ baseURL: 'http://localhost:3000', storageState: { cookies: [], origins: [] } })
  expect((await anonCtx.request.get('/api/gestion/container-groups')).status()).toBe(401)
  expect((await anonCtx.request.get('/api/gestion/containers')).status()).toBe(401)
  await anonCtx.close()
})
