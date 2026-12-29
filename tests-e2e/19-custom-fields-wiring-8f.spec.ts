/**
 * Phase 8F-4 — Câblage fiche + filtres custom + export CSV (scénarios direction).
 * T1 : ADMIN crée champ "Secteur" (ENUM 3 valeurs) → COMMERCIAL remplit
 *      "Importateur" → visible fiche.
 * T2 : Filtre liste clients par "Secteur = Importateur" → résultats corrects.
 * T3 : Export CSV → colonnes custom_<key> présentes avec valeur formatée.
 * T4 : Éditer le champ (label) → valeurs existantes préservées + fiche OK.
 * Cleanup : champ archivé (soft) + client archivé (soft).
 */
import { test, expect } from '@playwright/test'
import { ensureAdminUser, loginAdmin } from './helpers-p75'

const RUN = Date.now().toString(36)
const KEY = `secteur_w8f_${RUN}`
const LABEL = `Secteur 8F-4 ${RUN}`
const ENUM_VALUES = ['Importateur', 'Exportateur', 'Autre']
const CLIENT_A = `Client Filtre A ${RUN}`
const CLIENT_B = `Client Filtre B ${RUN}`

test.beforeAll(async () => {
  await ensureAdminUser()
})

/** Export avec tolérance 429 (rate limit 1/min/user — le run précédent peut
 *  avoir consommé le quota) : 1 retry après 61 s, sinon on rend la main. */
async function getExportWithRetry(req: import('@playwright/test').APIRequestContext): Promise<import('@playwright/test').APIResponse> {
  let res = await req.get('/api/gestion/clients/export?limit=50')
  if (res.status() === 429) {
    await new Promise((r) => setTimeout(r, 61_000))
    res = await req.get('/api/gestion/clients/export?limit=50')
  }
  return res
}

test('T1 → T4 — filtre + export + édition préservant les valeurs', async ({ browser }) => {
  const admin = await loginAdmin(browser)
  const req = admin.request

  // ---- Setup : champ ENUM + 2 clients, A=Importateur, B=Exportateur
  const cfRes = await req.post('/api/gestion/custom-fields', {
    data: { entityType: 'CLIENT', key: KEY, label: LABEL, fieldType: 'ENUM', enumValues: ENUM_VALUES, visibleInList: true, filterable: true },
  })
  expect(cfRes.status()).toBe(201)
  const fieldId = ((await cfRes.json()) as { definition: { id: string } }).definition.id

  const clients: { id: string; name: string }[] = []
  for (const name of [CLIENT_A, CLIENT_B]) {
    const res = await req.post('/api/gestion/clients', { data: { name, status: 'ACTIVE' } })
    expect(res.ok()).toBeTruthy()
    clients.push({ id: ((await res.json()) as { id: string }).id, name })
  }

  for (const [i, value] of ['Importateur', 'Exportateur'].entries()) {
    const res = await req.patch(`/api/gestion/custom-field-values/CLIENT/${clients[i].id}`, {
      data: { values: { [fieldId]: value } },
    })
    expect(res.ok()).toBeTruthy()
    const body = (await res.json()) as { ok: boolean; errors: unknown[] }
    expect(body.ok).toBe(true)
  }

  // ---- T1 : valeur visible sur la fiche (session COMMERCIAL = storageState défaut)
  const page = await (await browser.newContext()).newPage()
  await page.goto(`/gestion/clients/${clients[0].id}`)
  await page.waitForLoadState('networkidle')
  await expect(page.getByTestId('cf-section')).toBeVisible({ timeout: 15000 })
  await expect(page.getByTestId(`cf-input-${KEY}`)).toHaveValue('Importateur')
  await page.close()

  // ---- T2 : filtre custom sur la liste (API — le FilterSheet envoie customFilters JSON)
  const filterRes = await req.get(`/api/gestion/clients?limit=50&customFilters=${encodeURIComponent(JSON.stringify({ [fieldId]: 'Importateur' }))}`)
  expect(filterRes.ok()).toBeTruthy()
  const filtered = (await filterRes.json()) as { items: { id: string; name: string }[]; total: number }
  const ids = filtered.items.map((c) => c.id)
  expect(ids).toContain(clients[0].id) // A (Importateur) présent
  expect(ids).not.toContain(clients[1].id) // B (Exportateur) absent

  // filtre combiné ENUM hors options → 0 résultat, pas d'erreur
  const filterNone = await req.get(`/api/gestion/clients?limit=50&customFilters=${encodeURIComponent(JSON.stringify({ [fieldId]: 'Astronaute' }))}`)
  expect(filterNone.ok()).toBeTruthy()
  const none = (await filterNone.json()) as { total: number }
  expect(none.total).toBe(0)

  // filtre fieldId inconnu → 400 FIELD_UNKNOWN (validation stricte)
  const filterUnknown = await req.get(`/api/gestion/clients?limit=50&customFilters=${encodeURIComponent(JSON.stringify({ cf_inconnu: 'x' }))}`)
  expect(filterUnknown.status()).toBe(400)

  // ---- T4 : édition du label → valeurs préservées (l'export est fait après,
  // rate limit export = 1/min/user → un seul appel par run de test)
  const newLabel = `${LABEL} renommé`
  const patchRes = await req.patch(`/api/gestion/custom-fields/${fieldId}`, { data: { label: newLabel } })
  expect(patchRes.ok()).toBeTruthy()
  const valuesRes = await req.get(`/api/gestion/custom-field-values/CLIENT/${clients[0].id}`)
  const values = (await valuesRes.json()) as { items: { fieldId: string; value: unknown }[] }
  expect(values.items.find((v) => v.fieldId === fieldId)?.value).toBe('Importateur')

  // ---- T3 : export CSV → colonne custom_<key> + valeur (post-édition : key immuable)
  const exportRes = await getExportWithRetry(req)
  expect(exportRes.ok()).toBeTruthy()
  const csv = await exportRes.text()
  expect(csv).toContain(`custom_${KEY}`)
  const aLine = csv.split('\r\n').find((l) => l.includes(CLIENT_A)) ?? ''
  const bLine = csv.split('\r\n').find((l) => l.includes(CLIENT_B)) ?? ''
  expect(aLine).toContain('Importateur')
  expect(bLine).toContain('Exportateur')

  // ---- Cleanup soft (jamais de hard delete)
  await req.delete(`/api/gestion/custom-fields/${fieldId}`)
  await req.post('/api/gestion/clients/bulk/archive', {
    data: { clientIds: clients.map((c) => c.id), reason: `e2e 8F-4 cleanup ${RUN}` },
  })
  await admin.ctx.close()
})
