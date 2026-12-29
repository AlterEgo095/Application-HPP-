/**
 * Phase 4 — expéditions (scénarios 1-4).
 * P4-1 création → référence EXP-*
 * P4-2 transitions COLLECTED → IN_TRANSIT → CUSTOMS → DELIVERED
 * P4-3 swipe statut (SwipeableRow data-hpp-*) : swipe réel via touch CDP → transition API
 * P4-4 scan QR : /api/gestion/scan/[reference] < 1 s
 */
import { test, expect, type Page } from '@playwright/test'
import {
  p7Session, p7CloseSessions, p7CreateClient, p7CreateShipment, P7Cleaner, BASE,
} from '../p7/helpers'

const cleaner = new P7Cleaner()
interface PipelineBody { columns: { status: string; items: { reference: string }[] }[] }

/** Swipe tactile réel (touchstart → touchmove → touchend) via le protocole CDP. */
async function swipeRight(page: Page, selector: string): Promise<void> {
  const el = page.locator(selector)
  await el.scrollIntoViewIfNeeded()
  const box = await el.boundingBox()
  expect(box, `élément ${selector} introuvable/invisible`).toBeTruthy()
  const cdp = await page.context().newCDPSession(page)
  const cx = box!.x + 30
  const cy = box!.y + box!.height / 2
  const steps = [0, 40, 90, 130]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] })
  for (const dx of steps.slice(1)) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + dx, y: cy }] })
    await page.waitForTimeout(30)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

test.describe.serial('Phase 4 — expéditions', () => {
  let staff: Awaited<ReturnType<typeof p7Session>>
  let crmClientId = ''

  test.beforeAll(async ({ browser }) => {
    await P7Cleaner.sweepTestArtifacts() // auto-réparation des artifacts des runs précédents
    staff = await p7Session(browser, 'staff')
    const created = await p7CreateClient(staff.request, 'P7TEST Logistique')
    crmClientId = created.id
    cleaner.addClient(crmClientId)
  })

  test('P4-1 — création expédition → référence EXP-YYYY-NNNN + trackingId', async () => {
    const shipment = await p7CreateShipment(staff.request, crmClientId)
    cleaner.addShipment(shipment.id)
    expect(shipment.number).toMatch(/^EXP-\d{4}-\d{4}$/)
    expect(shipment.trackingId).toMatch(/^TRK-/)
    expect(shipment.status).toBe('COLLECTED')

    // visible dans la liste staff filtrée par client
    const list = await staff.request.get(`/api/gestion/shipments?clientId=${crmClientId}`)
    expect(list.status()).toBe(200)
    const { items } = (await list.json()) as { items: { id: string; number: string }[] }
    expect(items.some((s) => s.id === shipment.id)).toBe(true)
  })

  test('P4-2 — machine à états : COLLECTED → IN_TRANSIT → CUSTOMS → DELIVERED', async () => {
    const shipment = await p7CreateShipment(staff.request, crmClientId)
    cleaner.addShipment(shipment.id)

    const steps = [
      { to: 'IN_TRANSIT', note: 'P7TEST — départ du port', location: 'Shanghai' },
      { to: 'CUSTOMS', note: 'P7TEST — dédouanement en cours', location: 'Matadi' },
      { to: 'DELIVERED', note: 'P7TEST — livré au client', location: 'Kinshasa' },
    ] as const

    let current = 'COLLECTED'
    for (const step of steps) {
      const res = await staff.request.post(`/api/gestion/shipments/${shipment.id}/transition`, { data: { ...step } })
      expect(res.status()).toBe(200)
      const body = (await res.json()) as { shipment: { status: string } }
      expect(body.shipment.status).toBe(step.to)
      current = step.to
    }
    expect(current).toBe('DELIVERED')

    // transition interdite depuis DELIVERED (terminal)
    const illegal = await staff.request.post(`/api/gestion/shipments/${shipment.id}/transition`, {
      data: { to: 'IN_TRANSIT' },
    })
    expect(illegal.status()).toBe(400)
    expect(((await illegal.json()) as { error: string }).error).toBe('INVALID_TRANSITION')

    // événements tracés (historique public)
    const detail = await staff.request.get(`/api/gestion/shipments/${shipment.id}`)
    const full = (await detail.json()) as { shipment?: { events: { status: string }[] }; events?: { status: string }[] }
    const events = full.shipment?.events ?? full.events ?? []
    expect(events.map((e) => e.status)).toContain('IN_TRANSIT')
    expect(events.map((e) => e.status)).toContain('CUSTOMS')
    expect(events.map((e) => e.status)).toContain('DELIVERED')
  })

  test('P4-3 — swipe statut : SwipeableRow (data-hpp-swipeable) → transition API équivalente', async ({ browser }) => {
    // Le swipe UI de statut vit sur /gestion/pipeline (SwipeableRow, swipe droite → étape suivante).
    // Une expédition n'utilise pas SwipeableRow (sheet de transition dédiée) : on prouve donc
    // (a) le composant + le geste réel en pipeline, (b) l'équivalence API pour les expéditions.
    test.setTimeout(90000)

    // (a) demande publique → carte NEW → swipe droite = TRIAGED
    const stamp = `p7swipe-${Date.now().toString(36)}`
    const res = await fetch(`${BASE}/api/public/quote-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: `P7TEST Swipe ${stamp}`, contact: '+243990000999', email: `${stamp}@test.hpph.net`,
        service: 'FRET_MARITIME', origin: 'Shanghai', destination: 'Kinshasa',
        message: 'P7TEST swipe e2e', consent: true,
      }),
    })
    expect(res.status).toBe(200)
    const { reference } = (await res.json()) as { reference: string }

    // Traque la QuoteRequest pour le cleanup (le swipe la déplace en TRIAGED,
    // l'id ne change pas — sinon le pipeline board accumule des cartes P7TEST).
    const pipelineNew = await staff.request.get('/api/gestion/pipeline?status=NEW')
    const newCol = ((await pipelineNew.json()) as PipelineBody).columns.find((c) => c.status === 'NEW')
    const qrItem = newCol?.items.find((i) => i.reference === reference)
    if (qrItem) cleaner.addQuoteRequest(qrItem.id)

    const page = await staff.ctx.newPage()
    await page.goto('/gestion/pipeline')
    await page.waitForSelector('[data-hpp-pipeline-board]', { timeout: 30000 })
    const card = page.locator(`[data-hpp-pipeline-card]:has-text("${reference}")`)
    await expect(card).toBeVisible({ timeout: 20000 })
    const row = card.locator('xpath=ancestor::div[@data-hpp-swipeable]').first()
    await expect(row).toBeVisible()
    await expect(row).toHaveAttribute('data-hpp-swipeable', /.+/) // SwipeableRow expose bien data-hpp-*

    // swipe droite = action principale (TRIAGED) — on vérifie l'effet via l'API
    // et on re-swipe si le geste tactile n'a pas été intercepté (headless)
    const pipeline = await staff.request.get('/api/gestion/pipeline?status=TRIAGED')
    let col = ((await pipeline.json()) as PipelineBody).columns.find((c) => c.status === 'TRIAGED')
    let attempts = 0
    while (!col?.items.some((i) => i.reference === reference) && attempts < 3) {
      await swipeRight(page, `xpath=//div[@data-hpp-swipeable][.//text()[contains(., "${reference}")]]`)
      await page.waitForTimeout(800)
      const check = await staff.request.get('/api/gestion/pipeline?status=TRIAGED')
      col = ((await check.json()) as PipelineBody).columns.find((c) => c.status === 'TRIAGED')
      attempts++
    }
    expect(col?.items.some((i) => i.reference === reference), 'la carte doit avoir basculé en TRIAGED via swipe').toBe(true)
    await page.close()

    // (b) équivalence expédition : transition API = même effet que le geste UI
    const shipment = await p7CreateShipment(staff.request, crmClientId)
    cleaner.addShipment(shipment.id)
    const t = await staff.request.post(`/api/gestion/shipments/${shipment.id}/transition`, { data: { to: 'IN_TRANSIT' } })
    expect(t.ok()).toBeTruthy()
    expect(((await t.json()) as { shipment: { status: string } }).shipment.status).toBe('IN_TRANSIT')
  })

  test('P4-4 — scan QR : fiche résolue en < 1 s', async () => {
    const shipment = await p7CreateShipment(staff.request, crmClientId)
    cleaner.addShipment(shipment.id)

    // 1er appel (compilation éventuelle de la route) — non mesuré
    await staff.request.get(`/api/gestion/scan/${shipment.trackingId}`)
    const t0 = Date.now()
    const res = await staff.request.get(`/api/gestion/scan/${shipment.trackingId}`)
    const elapsed = Date.now() - t0
    expect(res.status()).toBe(200)
    const body = (await res.json()) as { shipment: { number: string; trackingId: string } }
    expect(body.shipment.number).toBe(shipment.number)
    expect(elapsed, `scan trop lent : ${elapsed} ms (attendu < 1000 ms)`).toBeLessThan(1000)
  })

  test.afterAll(async () => {
    await cleaner.flush()
    await p7CloseSessions()
  })
})
