/**
 * Phase 7.5 GAP-ADMIN-3 — Configuration entreprise (CompanyConfig).
 *
 * - `getCompanyConfig(key)` : lecture d'une clé.
 * - `getCompanyData()` : snapshot typé pour les PDFs (cache mémoire 60 s,
 *   invalidé sur PATCH/bulk → les futurs PDFs reflètent immédiatement).
 * - `updateCompanyConfigs()` : écriture + audit + invalidation cache.
 * - `validateConfigValue()` : validation par type + regex optionnelle.
 *
 * Immuabilité (interdit 5) : les PDFs déjà émis ne sont JAMAIS régénérés —
 * ce module n'affecte que les documents futurs (cf. hpp-invoice-service).
 */
import { db } from '@/lib/db'
import { writeAuditLog } from '@/lib/hpp-audit'
import { HttpError } from '@/lib/hpp-errors'

export type ConfigType = 'STRING' | 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'ENUM'
export type ConfigCategory = 'COMPANY' | 'LEGAL' | 'PAYMENT' | 'BRANDING' | 'SYSTEM'

export interface CompanyConfigRow {
  id: string
  key: string
  value: string
  /** Widening volontaire (8A) : la ligne Prisma expose `type: string` — l'union
   *  ConfigType est validée au runtime dans validateConfigValue(). */
  type: string
  category: string
  label: string
  description: string | null
  required: boolean
  enumValues: string | null
  validation: string | null
  updatedBy: string | null
  updatedAt: Date
}

// ---------- Cache mémoire (60 s, invalidé sur écriture) ----------

let cache: { data: Record<string, string>; at: number } | null = null
const CACHE_TTL_MS = 60_000

export function invalidateCompanyConfigCache() {
  cache = null
}

// ---------- Validation ----------

/** Valide une valeur selon le type + regex optionnelle. Retourne la valeur stringifiée ou lève HttpError 400. */
export function validateConfigValue(row: Pick<CompanyConfigRow, 'key' | 'type' | 'enumValues' | 'validation' | 'label'>, raw: unknown): string {
  switch (row.type) {
    case 'NUMBER': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'))
      if (!Number.isFinite(n) || n <= 0) {
        throw new HttpError(400, 'CONFIG_INVALID', `${row.label} doit être un nombre > 0`)
      }
      return String(n)
    }
    case 'BOOLEAN': {
      if (typeof raw === 'boolean') return raw ? 'true' : 'false'
      const s = String(raw).toLowerCase()
      if (s === 'true' || s === 'false') return s
      throw new HttpError(400, 'CONFIG_INVALID', `${row.label} doit être vrai ou faux`)
    }
    case 'ENUM': {
      const allowed: string[] = JSON.parse(row.enumValues ?? '[]')
      const s = String(raw)
      if (!allowed.includes(s)) {
        throw new HttpError(400, 'CONFIG_INVALID', `${row.label} doit valoir : ${allowed.join(', ')}`)
      }
      return s
    }
    case 'TEXT': {
      const s = String(raw ?? '')
      if (s.length > 5000) throw new HttpError(400, 'CONFIG_INVALID', `${row.label} : max 5000 caractères`)
      return s
    }
    case 'STRING':
    default: {
      const s = String(raw ?? '').trim()
      if (s.length === 0 || s.length > 500) {
        throw new HttpError(400, 'CONFIG_INVALID', `${row.label} doit contenir 1 à 500 caractères`)
      }
      return s
    }
  }
}

/** Regex optionnelle (ex: NIF format RDC). */
export function validateRegex(row: Pick<CompanyConfigRow, 'key' | 'validation' | 'label'>, value: string) {
  if (!row.validation) return
  try {
    if (!new RegExp(row.validation).test(value)) {
      throw new HttpError(400, 'CONFIG_REGEX', `${row.label} : format invalide`)
    }
  } catch (e) {
    if (e instanceof HttpError) throw e
    // regex invalide en base : on n'empêche pas la saisie (log visible)
    console.error(`[settings] regex invalide pour ${row.key}`, e)
  }
}

// ---------- Lecture ----------

export async function getCompanyConfig(key: string): Promise<string | null> {
  const row = await db.companyConfig.findUnique({ where: { key } })
  return row?.value ?? null
}

/** Snapshot des valeurs par clé (cache 60 s). */
export async function getCompanyValues(): Promise<Record<string, string>> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.data
  const rows = await db.companyConfig.findMany()
  const data: Record<string, string> = {}
  for (const r of rows) data[r.key] = r.value
  cache = { data, at: Date.now() }
  return data
}

export interface CompanyData {
  name: string
  legalName: string
  email: string
  phone: string
  address: string
  website: string
  nif: string | null
  rccm: string | null
  cgv: string
  cgvVersion: string
  mpesaNumber: string | null
  orangeNumber: string | null
  airtelNumber: string | null
  bankAccount: string | null
  defaultCurrency: 'USD' | 'CDF'
  exchangeRateCdf: number
  logoUrl: string
  primaryColor: string
  quoteValidityDays: number
  invoiceDueDays: number
  rateLimitLogin: number
  /** true si NIF ou RCCM manquant → bandeau warning PDF + UI. */
  legalIncomplete: boolean
}

/**
 * Pré-chauffe le cache société AVANT une transaction SQLite.
 * Les rendus PDF (renderInvoicePdf…) interrogent CompanyData DANS une tx qui
 * détient déjà le verrou d'écriture — toute requête imbriquée serait bloquée.
 * Appelé par issueInvoice / voidInvoice / sendQuote avant db.$transaction.
 */
export async function prewarmCompanyCache(): Promise<void> {
  await getCompanyData().catch(() => {
    // cache non critique : les PDFs retomberont sur les valeurs par défaut
  })
}

/** Coordonnées pour les documents commerciaux (fallback : hpp-company.ts). */
export async function getCompanyData(): Promise<CompanyData> {
  const v = await getCompanyValues()
  const nif = v.nif?.trim() || null
  const rccm = v.rccm?.trim() || null
  return {
    name: v.company_name || 'HPP Import-Export',
    legalName: v.company_legal_name || '',
    email: v.company_email || 'contact@hpph.net',
    phone: v.company_phone || '+243 813 365 787',
    address: v.company_address || 'Kinshasa, République Démocratique du Congo',
    website: v.company_website || 'hpph.net',
    nif,
    rccm,
    cgv: v.cgv || '',
    cgvVersion: v.cgv_version || '1.0',
    mpesaNumber: v.mpesa_number || null,
    orangeNumber: v.orange_number || null,
    airtelNumber: v.airtel_number || null,
    bankAccount: v.bank_account || null,
    defaultCurrency: v.default_currency === 'CDF' ? 'CDF' : 'USD',
    exchangeRateCdf: Number(v.exchange_rate_cdf) || 2800,
    logoUrl: v.logo_url || '',
    primaryColor: v.primary_color || '#0B5FFF',
    quoteValidityDays: Number(v.quote_validity_days) || 30,
    invoiceDueDays: Number(v.invoice_due_days) || 15,
    rateLimitLogin: Number(v.rate_limit_login) || 5,
    legalIncomplete: !nif || !rccm,
  }
}

// ---------- Écriture ----------

export async function updateCompanyConfig(
  actor: { sub: string; role: string },
  key: string,
  raw: unknown,
): Promise<CompanyConfigRow> {
  const row = await db.companyConfig.findUnique({ where: { key } })
  if (!row) throw new HttpError(404, 'NOT_FOUND', `Configuration « ${key} » inconnue`)
  const value = validateConfigValue(row, raw)
  validateRegex(row, value)
  const updated = await db.companyConfig.update({ where: { key }, data: { value, updatedBy: actor.sub } })
  invalidateCompanyConfigCache()
  await writeAuditLog({
    actorId: actor.sub,
    actorRole: actor.role,
    action: 'SETTINGS_UPDATED',
    entity: 'CompanyConfig',
    entityId: key,
    meta: { key, value: value.slice(0, 200) },
  })
  return updated
}

/** Bulk en transaction (une seule invalidation + un seul audit récapitulatif). */
export async function updateCompanyConfigsBulk(
  actor: { sub: string; role: string },
  entries: Record<string, unknown>,
): Promise<{ updated: string[]; rejected: { key: string; reason: string }[] }> {
  const keys = Object.keys(entries)
  if (keys.length === 0) throw new HttpError(400, 'CONFIG_EMPTY', 'Aucune configuration fournie')
  const rows = await db.companyConfig.findMany({ where: { key: { in: keys } } })
  const byKey = new Map(rows.map((r) => [r.key, r]))

  const validated: { key: string; value: string }[] = []
  const rejected: { key: string; reason: string }[] = []
  for (const key of keys) {
    const row = byKey.get(key)
    if (!row) {
      rejected.push({ key, reason: 'Configuration inconnue' })
      continue
    }
    try {
      const value = validateConfigValue(row, entries[key])
      validateRegex(row, value)
      validated.push({ key, value })
    } catch (e) {
      rejected.push({ key, reason: e instanceof Error ? e.message : 'Valeur invalide' })
    }
  }

  if (validated.length > 0) {
    await db.$transaction(
      validated.map((v) => db.companyConfig.update({ where: { key: v.key }, data: { value: v.value, updatedBy: actor.sub } })),
    )
    invalidateCompanyConfigCache()
    await writeAuditLog({
      actorId: actor.sub,
      actorRole: actor.role,
      action: 'SETTINGS_UPDATED',
      entity: 'CompanyConfig',
      meta: { bulk: validated.map((v) => v.key), rejected: rejected.map((r) => r.key) },
    })
  }
  return { updated: validated.map((v) => v.key), rejected }
}

/** Toutes les configs groupées par catégorie (+ flag missing pour required vides). */
export async function listCompanyConfigs(): Promise<{
  categories: Record<string, (CompanyConfigRow & { missing: boolean })[]>
}> {
  const rows = await db.companyConfig.findMany({ orderBy: [{ category: 'asc' }, { key: 'asc' }] })
  const categories: Record<string, (CompanyConfigRow & { missing: boolean })[]> = {}
  for (const r of rows) {
    categories[r.category] ??= []
    categories[r.category].push({ ...r, missing: r.required && (!r.value || r.value.trim() === '') })
  }
  return { categories }
}
