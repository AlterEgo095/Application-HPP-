import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, fmtDate, fmtDateTime, fmtMoney } from '@/lib/hpp-client'

/** Séparateur de milliers attendu : espace fine insécable (U+202F). */
const THIN = '\u202f'

describe('fmtMoney — séparateur de milliers U+202F, devise par défaut USD', () => {
  it('sépare les milliers avec U+202F', () => {
    expect(fmtMoney(1234567)).toBe(`1${THIN}234${THIN}567 USD`)
  })

  it('0 → "0 USD" sans séparateur', () => {
    expect(fmtMoney(0)).toBe('0 USD')
  })

  it('montant négatif → signe - devant, séparateurs conservés', () => {
    expect(fmtMoney(-9500)).toBe(`-9${THIN}500 USD`)
    expect(fmtMoney(-0.4)).toBe('-0 USD')
  })

  it('grands nombres (milliards) → un séparateur par tranche de 3', () => {
    expect(fmtMoney(1234567890)).toBe(`1${THIN}234${THIN}567${THIN}890 USD`)
  })

  it('tranche simple de 3 chiffres exactement (999 vs 1000)', () => {
    expect(fmtMoney(999)).toBe('999 USD')
    expect(fmtMoney(1000)).toBe(`1${THIN}000 USD`)
  })

  it('arrondit les centimes (Math.round) avant formatage', () => {
    expect(fmtMoney(1234.6)).toBe(`1${THIN}235 USD`)
    expect(fmtMoney(1234.4)).toBe(`1${THIN}234 USD`)
  })

  it('devise personnalisée en 2e paramètre', () => {
    expect(fmtMoney(500, 'EUR')).toBe('500 EUR')
    expect(fmtMoney(7800, 'XAF')).toBe(`7${THIN}800 XAF`)
  })
})

describe('fmtDate — "JJ mois YYYY" en UTC', () => {
  it('formate depuis une ISO string : 2026-01-05T10:30:00Z → "05 janv. 2026"', () => {
    expect(fmtDate('2026-01-05T10:30:00.000Z')).toBe('05 janv. 2026')
  })

  it('accepte un objet Date', () => {
    expect(fmtDate(new Date('2026-08-01T00:00:00.000Z'))).toBe('01 août 2026')
  })

  it('borne haute d\u2019une journée : 23:59:59Z reste le jour courant (UTC)', () => {
    expect(fmtDate('2026-12-31T23:59:59.000Z')).toBe('31 déc. 2026')
  })

  it('padding du jour à 2 chiffres', () => {
    expect(fmtDate('2026-03-09T00:00:00.000Z')).toBe('09 mars 2026')
  })
})

describe('fmtDateTime — UTC "JJ mois, HH:MM"', () => {
  it('2026-01-05T14:30:00Z → "05 janv., 14:30"', () => {
    expect(fmtDateTime('2026-01-05T14:30:00.000Z')).toBe('05 janv., 14:30')
  })

  it('paddings heure/minute à 2 chiffres : 08:05', () => {
    expect(fmtDateTime('2026-03-09T08:05:00.000Z')).toBe('09 mars, 08:05')
  })

  it('accepte aussi un objet Date (même branche que l\u2019ISO string)', () => {
    expect(fmtDateTime(new Date('2026-04-01T16:42:00.000Z'))).toBe('01 avr., 16:42')
  })

  it('toujours UTC (pas de bascule sur le TZ local pour les instants proches de minuit)', () => {
    expect(fmtDateTime('2025-12-31T23:59:00.000Z')).toBe('31 déc., 23:59')
    expect(fmtDateTime('2026-02-01T00:07:00.000Z')).toBe('01 févr., 00:07')
  })
})

describe('déterminisme SSR/client (anti-mismatch hydration #418)', () => {
  it('même entrée → même sortie pour les 3 formateurs', () => {
    const iso = '2026-07-14T09:07:00.000Z'
    const ssr = { date: fmtDate(iso), dateTime: fmtDateTime(iso), money: fmtMoney(1234.56) }
    const client = { date: fmtDate(iso), dateTime: fmtDateTime(iso), money: fmtMoney(1234.56) }
    expect(client).toEqual(ssr)
    expect(ssr.date).toBe('14 juil. 2026')
    expect(ssr.dateTime).toBe('14 juil., 09:07')
    expect(ssr.money).toBe(`1${THIN}235 USD`)
  })

  it('chaque appel sur la même entrée est idempotent', () => {
    const iso = '2026-11-21T18:45:00.000Z'
    const first = fmtDateTime(iso)
    expect(fmtDateTime(iso)).toBe(first)
    expect(fmtDate(iso)).toBe(fmtDate(iso))
    expect(fmtMoney(4242)).toBe(fmtMoney(4242))
    expect(first).toBe('21 nov., 18:45')
  })
})

describe('api() — client HTTP homogène (couverture complète de hpp-client.ts)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('retourne le JSON décodé en cas de succès et force Content-Type: application/json', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, id: 7 }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const data = await api<{ ok: boolean; id: number }>('/api/test')
    expect(data).toEqual({ ok: true, id: 7 })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/test',
      expect.objectContaining({
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      }),
    )
  })

  it('fusionne les headers additionnels fournis par l\u2019appelant', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await api('/api/test', { headers: { Authorization: 'Bearer x' } })
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined
    expect(init?.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer x',
    })
  })

  it('!ok avec un corps JSON → Error(data.error)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ error: 'Interdit' }), { status: 403 }),
    ))
    await expect(api('/api/test')).rejects.toThrow('Interdit')
  })

  it('!ok avec corps non-JSON → Error("Erreur <status>")', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response('<html>Server error</html>', { status: 500 }),
    ))
    await expect(api('/api/test')).rejects.toThrow('Erreur 500')
  })

  it('401 avec window défini (browser) → redirection vers /login puis Error', async () => {
    const fakeWindow = { location: { href: '' } }
    vi.stubGlobal('window', fakeWindow)
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ error: 'Session expirée' }), { status: 401 }),
    ))

    await expect(api('/api/test')).rejects.toThrow('Session expirée')
    expect(fakeWindow.location.href).toBe('/login')
  })

  it('401 sans window (node/SSR) → rejet sans redirection', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }),
    ))
    await expect(api('/api/test')).rejects.toThrow('Unauthorized')
  })
})
