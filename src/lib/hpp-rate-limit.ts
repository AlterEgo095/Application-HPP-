/**
 * Rate limiting en mémoire (D11) — rate-limiter-flexible, 1 process.
 * Buckets : public-quote 10/min, public-contact 20/min, login 5/min, api 120/min.
 *
 * Phase 7.5 (D-P7.5-7) : le bucket `auth-login` suit la configuration
 * entreprise `rate_limit_login` (CompanyConfig, défaut 5, borné 1-100,
 * cache 60 s) — l'ADMIN peut l'ajuster depuis /gestion/more/settings.
 */
import { RateLimiterMemory } from 'rate-limiter-flexible'
import { db } from '@/lib/db'

const limiters = {
  'public-quote': new RateLimiterMemory({ points: 10, duration: 60 }),
  'public-contact': new RateLimiterMemory({ points: 20, duration: 60 }),
  'auth-login': new RateLimiterMemory({ points: 5, duration: 60 }),
  'auth-register': new RateLimiterMemory({ points: 5, duration: 60 }),
  api: new RateLimiterMemory({ points: 120, duration: 60 }),
  // Phase 2 : export CSV 1/min/user (§3.1) + aperçu portail 60/min (§3.10)
  'gestion-export': new RateLimiterMemory({ points: 1, duration: 60 }),
  'gestion-preview': new RateLimiterMemory({ points: 60, duration: 60 }),
  // Phase 6.5 : WebAuthn login 5/min par IP (D20 — brute force)
  'auth-webauthn': new RateLimiterMemory({ points: 5, duration: 60 }),
  // Phase 8D-2 : tracking profil (location/data) 10/min/user (clé = userId)
  'profile-tracking': new RateLimiterMemory({ points: 10, duration: 60 }),
  // Phase 8D-3 : assistant IA chat 10/min/user (clé = userId, bucket 8E)
  'ai-assistant': new RateLimiterMemory({ points: 10, duration: 60 }),
  // Phase 8G (restauration) : email 10/min · search 20/min · commentaires 30/min
  'gestion-email': new RateLimiterMemory({ points: 10, duration: 60 }),
  'gestion-search': new RateLimiterMemory({ points: 20, duration: 60 }),
  'gestion-comment': new RateLimiterMemory({ points: 30, duration: 60 }),
  // Phase 8C : message de masse 5/min/user
  'mass-message': new RateLimiterMemory({ points: 5, duration: 60 }),
  // Phase 8H-2 : navigation calendrier 30/min/user (clé = userId)
  'gestion-calendar': new RateLimiterMemory({ points: 30, duration: 60 }),
}

export type Bucket = keyof typeof limiters

export function clientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for')
  if (xff) return xff.split(',')[0].trim()
  return req.headers.get('x-real-ip') ?? '0.0.0.0'
}

// ---------- auth-login dynamique (D-P7.5-7) ----------

let loginLimiter: RateLimiterMemory | null = null
let loginLimiterAt = 0

async function currentLoginLimiter(): Promise<RateLimiterMemory> {
  if (loginLimiter && Date.now() - loginLimiterAt < 60_000) return loginLimiter
  let points = 5
  try {
    const cfg = await db.companyConfig.findUnique({ where: { key: 'rate_limit_login' }, select: { value: true } })
    const n = Number(cfg?.value)
    if (Number.isFinite(n)) points = Math.min(Math.max(Math.round(n), 1), 100)
  } catch {
    points = 5 // DB indisponible → défaut sûr
  }
  loginLimiter = new RateLimiterMemory({ points, duration: 60 })
  loginLimiterAt = Date.now()
  return loginLimiter
}

export function checkRateLimit(bucket: Bucket, ip: string): Promise<boolean> {
  if (bucket === 'auth-login') {
    return currentLoginLimiter()
      .then((lim) => lim.consume(ip).then(() => true).catch(() => false))
      .catch(() => false)
  }
  return limiters[bucket]
    .consume(ip)
    .then(() => true)
    .catch(() => false)
}
