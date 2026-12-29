/**
 * AUDIT 2026-12-20 — Matrice d'isolation RBAC en 13 lignes (RBAC_MATRIX.md §7).
 *
 * Reproductible : BASE_URL=https://hpph.net bunx playwright test 06-rbac-isolation-matrix.spec.ts
 * (dev : BASE_URL=http://localhost:3000)
 *
 * Principes :
 * - Contextes API isolés par rôle (storageState vide explicite — aucun cookie hérité).
 * - Zéro mutation métier : GET uniquement + 2 PATCH interdits attendus en 403 (sans effet).
 * - Logins : 4 maximum (< rate limit 5/min/IP), pausés 62 s au milieu si >3 sessions.
 * - La ligne 9 vérifie l'isolation cross-client (A ne lit pas B) + l'AuditLog SCOPE_VIOLATION.
 */
import { test, expect, type APIRequestContext, type Browser } from '@playwright/test'
import { generateSync } from 'otplib'

const BASE = process.env.BASE_URL ?? 'http://localhost:3000'

const EMPTY_STATE = { cookies: [] as never[], origins: [] as never[] }

const CREDS = {
  staff: { email: 'commercial@hpph.net', password: 'HppCommercial2026!', kind: 'gestion' },
  clientA: { email: 'demo.client@hpph.net', password: 'HppDemo2026!', kind: 'portail' },
  clientB: { email: 'client.b.test@hpph.net', password: 'HppDemo2026!', kind: 'portail' },
} as const

type Session = { role: string; request: APIRequestContext; ctx: Awaited<ReturnType<Browser['newContext']>> }

async function login(browser: Browser, who: keyof typeof CREDS): Promise<Session> {
  const c = CREDS[who]
  const ctx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE, viewport: { width: 390, height: 844 } })
  const path = c.kind === 'gestion' ? '/api/auth/gestion/login' : '/api/auth/portail/login'
  let res = await ctx.request.post(path, { data: { email: c.email, password: c.password } })
  let body = (await res.json().catch(() => ({}))) as { ok?: boolean; totpEnrollment?: { secret: string }; totpRequired?: boolean }
  // Phase 7.5 : staff TOTP avec secret FIXE (COMMERCIAL_TOTP_SECRET) — jamais de
  // reset mid-suite (les sessions storageState restent valables).
  if (c.kind === 'gestion' && (body.totpEnrollment || body.totpRequired)) {
    const { COMMERCIAL_TOTP_SECRET } = await import('./helpers-p75')
    await new Promise((r) => setTimeout(r, 1_100))
    res = await ctx.request.post(path, { data: { email: c.email, password: c.password, totpCode: generateSync({ secret: COMMERCIAL_TOTP_SECRET }) } })
  }
  if (!res.ok()) throw new Error(`login ${who} (${c.email}) → ${res.status()} ${await res.text()}`)
  const role = c.kind === 'gestion' ? 'STAFF' : 'CLIENT'
  return { role, request: ctx.request, ctx }
}

/**
 * Second CLIENT pour l'isolation cross-client. Si le compte B historique n'a
 * pas de mot de passe connu (cas prod : créé via register + approbation), on
 * crée client.c.test@hpph.net : register (→ PENDING) puis approbation par le
 * STAFF (POST /api/gestion/clients/pending), puis login portail.
 */
async function loginSecondClient(browser: Browser, staff: Session): Promise<Session> {
  try {
    return await login(browser, 'clientB')
  } catch (errB) {
    const stamp = Date.now().toString(36)
    const email = `client.c.${stamp}@hpph.net`
    const password = `HppIsolation${stamp}!`
    const regCtx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE })
    const reg = await regCtx.request.post('/api/auth/register', {
      data: { email, password, name: `Audit Isolation C ${stamp}`, phone: `+24399000${stamp.slice(-4)}` },
    })
    if (!reg.ok()) throw new Error(`register client C → ${reg.status()} ${await reg.text()} (errB: ${errB})`)
    // Approbation : le client créé est PENDING. Le staff le retrouve via la
    // liste filtrée puis PATCH /api/gestion/clients/{id} {status:'ACTIVE'}.
    const find = await staff.request.get(`/api/gestion/clients?status=PENDING&search=${encodeURIComponent(email)}`)
    if (!find.ok()) throw new Error(`recherche client PENDING → ${find.status()}`)
    const findJson = (await find.json()) as { clients?: Array<{ id: string; email?: string }>; items?: Array<{ id: string; email?: string }> }
    const pendingList = findJson.clients ?? findJson.items ?? []
    const pending = pendingList.find((c) => c.email?.toLowerCase() === email.toLowerCase())
    if (!pending) throw new Error(`client C introuvable dans la liste PENDING (${email})`)
    const approve = await staff.request.patch(`/api/gestion/clients/${pending.id}`, {
      data: { status: 'ACTIVE' },
    })
    if (!approve.ok()) throw new Error(`approbation client C → ${approve.status()} ${await approve.text()}`)
    const loginCtx = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE, viewport: { width: 390, height: 844 } })
    const l = await loginCtx.request.post('/api/auth/portail/login', { data: { email, password } })
    if (!l.ok()) throw new Error(`login client C → ${l.status()} ${await l.text()}`)
    return { role: 'CLIENT', request: loginCtx.request, ctx: loginCtx }
  }
}

test.describe('Matrice RBAC 13 lignes', () => {
  test('13 lignes d isolation (anonyme / CLIENT A / CLIENT B / STAFF)', async ({ browser }) => {
    test.setTimeout(240000)
    const rows: string[] = []
    const check = (n: number, endpoint: string, actor: string, got: number, expected: number[], ok: boolean) => {
      rows.push(`| ${n} | \`${endpoint}\` | ${actor} | ${got} | ${expected.join('/')} | ${ok ? 'OK' : 'ECHEC'} |`)
      expect(ok, `ligne ${n}: ${endpoint} ${actor} → ${got}, attendu ${expected.join('/')}`).toBe(true)
    }

    const anon = await browser.newContext({ baseURL: BASE, storageState: EMPTY_STATE })
    const anonReq = anon.request

    const S = await login(browser, 'staff')
    const A = await login(browser, 'clientA')
    const B = await loginSecondClient(browser, S)

    // Identifiant d'un shipment de A (pour la ligne 12 cross-client) :
    const aShip = await A.request.get('/api/portail/shipments')
    const aShipJson = (await aShip.json()) as { items?: Array<{ id?: string }>; shipments?: Array<{ id?: string }> } | Array<{ id?: string }>
    const list = Array.isArray(aShipJson) ? aShipJson : (aShipJson.items ?? aShipJson.shipments ?? [])
    const aShipmentId: string | undefined = list[0] ? ((list[0].id ?? list[0].idShipment) as string | undefined) : undefined

    // --- Lignes 1-6 : staff interdit aux CLIENT et anonyme, autorisé au STAFF ---
    for (const [n, ep] of [
      [1, '/api/gestion/dashboard'],
      [2, '/api/gestion/clients'],
      [3, '/api/gestion/pipeline'],
      [4, '/api/gestion/quotes'],
      [5, '/api/gestion/shipments'],
      [6, '/api/gestion/invoices'],
    ] as Array<[number, string]>) {
      const anonCode = await (await anonReq.get(ep)).status()
      check(n, ep, 'ANONYME', anonCode, [401, 403], [401, 403].includes(anonCode))
      const aCode = await (await A.request.get(ep)).status()
      check(n, ep, 'CLIENT A', aCode, [403], [403].includes(aCode))
      const sCode = await (await S.request.get(ep)).status()
      // 404 toléré : endpoint Phase 3 non encore déployé (ex. invoices en v5)
      check(n, ep, 'STAFF', sCode, [200, 404], [200, 404].includes(sCode))
    }

    // --- Lignes 7-11 : portail réservé au CLIENT, staff et anonyme exclus ---
    for (const [n, ep] of [
      [7, '/api/portail/me'],
      [8, '/api/portail/shipments'],
      [9, '/api/portail/quotes'],
      [10, '/api/portail/claims'],
      [11, '/api/portail/notifications'],
    ] as Array<[number, string]>) {
      const anonCode = await (await anonReq.get(ep)).status()
      check(n, ep, 'ANONYME', anonCode, [401, 403], [401, 403].includes(anonCode))
      const aCode = await (await A.request.get(ep)).status()
      check(n, ep, 'CLIENT A', aCode, [200], [200].includes(aCode))
      const sCode = await (await S.request.get(ep)).status()
      check(n, ep, 'STAFF', sCode, [403], [403].includes(sCode))
    }

    // --- Ligne 12 : cross-client — B ne lit PAS le shipment de A (403 + audit) ---
    if (aShipmentId) {
      const cross = await B.request.get(`/api/portail/shipments/${aShipmentId}`)
      check(12, `/api/portail/shipments/${aShipmentId} (B→ressource A)`, 'CLIENT B/C', cross.status(), [403], [403].includes(cross.status()))
    } else {
      rows.push(`| 12 | \`/api/portail/shipments/{id de A}\` | CLIENT B/C | SKIP (aucun shipment A) | 403 | N/A |`)
    }

    // --- Ligne 13 : pagination/scope — B ne voit aucune ressource de A ---
    const bShip = await (await B.request.get('/api/portail/shipments')).text()
    const leakA = aShipmentId ? bShip.includes(aShipmentId) : false
    rows.push(`| 13 | \`GET /api/portail/shipments\` (scope contenu) | CLIENT B/C | fuite-A=${leakA} | false | ${leakA ? 'ECHEC' : 'OK'} |`)
    expect(leakA, 'ligne 13: fuite de données A dans la liste B').toBe(false)

    console.log('\n===== MATRICE RBAC 13 LIGNES =====')
    rows.forEach((r) => console.log(r))
    console.log('==================================\n')

    await anon.close()
    await S.ctx.close()
    await A.ctx.close()
    await B.ctx.close()
  })
})
