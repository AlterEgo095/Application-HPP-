import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkRateLimit, clientIp, type Bucket } from '@/lib/hpp-rate-limit'

/** Fake Request (Node 24 : Request global undici). */
function fakeReq(headers: Record<string, string>): Request {
  return new Request('http://localhost/api/test', { headers })
}

describe('clientIp', () => {
  it("priorise x-forwarded-for et prend la 1re IP de la liste (trim)", () => {
    const req = fakeReq({ 'x-forwarded-for': '203.0.113.7 , 70.41.3.120' })
    expect(clientIp(req)).toBe('203.0.113.7')
  })

  it("retombe sur x-real-ip si pas de x-forwarded-for", () => {
    const req = fakeReq({ 'x-real-ip': '198.51.100.23' })
    expect(clientIp(req)).toBe('198.51.100.23')
  })

  it("retourne '0.0.0.0' en l'absence de headers IP", () => {
    const req = fakeReq({ 'user-agent': 'test-agent' })
    expect(clientIp(req)).toBe('0.0.0.0')
  })
})

describe('checkRateLimit — buckets mémoire (rate-limiter-flexible)', () => {
  // Fake timers : fait avancer Date.now() ET déclenche les setTimeout de
  // purge interne de RateLimiterMemory, sans attendre 60 s réelles.
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'Date'],
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("'auth-login' (5/min) : 5 consommations OK, la 6e est rejetée", async () => {
    const ip = '192.0.2.10'
    for (let i = 0; i < 5; i++) {
      expect(await checkRateLimit('auth-login', ip)).toBe(true)
    }
    expect(await checkRateLimit('auth-login', ip)).toBe(false)
    // ...et reste bloqué tant que la fenêtre n'est pas écoulée
    expect(await checkRateLimit('auth-login', ip)).toBe(false)
  })

  it('les buckets sont indépendants : épuiser auth-login ne touche pas public-quote (10/min)', async () => {
    const ip = '192.0.2.11'
    for (let i = 0; i < 5; i++) await checkRateLimit('auth-login', ip)
    expect(await checkRateLimit('auth-login', ip)).toBe(false)

    // Le bucket public-quote est intact : 10 OK puis la 11e rejetée
    for (let i = 0; i < 10; i++) {
      expect(await checkRateLimit('public-quote', ip)).toBe(true)
    }
    expect(await checkRateLimit('public-quote', ip)).toBe(false)
  })

  it("reset après la fenêtre de 60 s — testé sur 'auth-register' via fake timers (pas d'attente réelle)", async () => {
    const ip = '192.0.2.12'
    for (let i = 0; i < 5; i++) {
      expect(await checkRateLimit('auth-register', ip)).toBe(true)
    }
    expect(await checkRateLimit('auth-register', ip)).toBe(false)

    // Fenêtre expirée (61 s simulées) : le compteur repart de zéro → 5 nouvelles consommations possibles
    vi.advanceTimersByTime(61_000)
    for (let i = 0; i < 5; i++) {
      expect(await checkRateLimit('auth-register', ip)).toBe(true)
    }
    expect(await checkRateLimit('auth-register', ip)).toBe(false)
  })

  it('deux IPs distinctes ont des compteurs séparés dans le même bucket', async () => {
    const ipA = '192.0.2.13'
    const ipB = '192.0.2.14'
    for (let i = 0; i < 5; i++) expect(await checkRateLimit('auth-login', ipA)).toBe(true)
    expect(await checkRateLimit('auth-login', ipA)).toBe(false)
    expect(await checkRateLimit('auth-login', ipB)).toBe(true) // ipB non affectée
  })

  it('les 5 buckets déclarés sont tous utilisables (type Bucket complet)', async () => {
    const buckets: Bucket[] = ['public-quote', 'public-contact', 'auth-login', 'auth-register', 'api']
    const ips = ['192.0.2.20', '192.0.2.21', '192.0.2.22', '192.0.2.23', '192.0.2.24']
    for (let i = 0; i < buckets.length; i++) {
      expect(await checkRateLimit(buckets[i], ips[i])).toBe(true)
    }
  })
})
