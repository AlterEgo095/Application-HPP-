/**
 * Scrubbing PII des events Sentry (Phase 7.1 — OWASP A09).
 * Ne jamais envoyer : password/secret/token/totp, email utilisateur, cookies,
 * en-têtes d'autorisation. Les messages d'erreur métier (codes HPP) passent.
 * Signature générique pass-through : assignable au `beforeSend` de Sentry.
 */

type Scrubbable = {
  user?: Record<string, unknown> | null
  request?: {
    headers?: Record<string, unknown>
    data?: unknown
    query_string?: unknown
    [k: string]: unknown
  } | null
  extra?: Record<string, unknown> | null
}

const REDACTED = '[redacted]'
const SECRET_KEYS = /password|secret|token|authorization|cookie|totp|backupcode|apikey|api_key/i

export function scrubEvent<E>(event: E): E {
  const e = event as Scrubbable
  // user : email/jamais ; on garde un id opaque si présent
  if (e.user) {
    delete e.user.email
    delete e.user.username
    delete e.user.ip_address
  }
  // request headers : on retire tout ce qui peut porter des credentials
  if (e.request?.headers) {
    for (const key of Object.keys(e.request.headers)) {
      if (SECRET_KEYS.test(key)) e.request.headers[key] = REDACTED
    }
  }
  // request data (body JSON) : rédaction récursive des champs sensibles
  if (e.request?.data && typeof e.request.data === 'object') {
    redactDeep(e.request.data as Record<string, unknown>)
  }
  // query string (peut contenir ?email=…)
  if (e.request?.query_string) e.request.query_string = REDACTED
  // extra : rédaction récursive des valeurs d'objets suspects
  if (e.extra) redactDeep(e.extra)
  return event
}

function redactDeep(obj: Record<string, unknown>, depth = 0): void {
  if (depth > 6) return
  for (const key of Object.keys(obj)) {
    if (SECRET_KEYS.test(key)) {
      obj[key] = REDACTED
    } else if (typeof obj[key] === 'string' && obj[key].length > 2000) {
      obj[key] = (obj[key] as string).slice(0, 2000)
    } else if (obj[key] && typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
      redactDeep(obj[key] as Record<string, unknown>, depth + 1)
    } else if (Array.isArray(obj[key])) {
      obj[key] = '[array-redacted]'
    }
  }
}
