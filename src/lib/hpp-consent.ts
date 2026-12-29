/**
 * Phase 8D-1 — Consentement granulaire (D-P8D-1 = A).
 *
 * 4 finalités : DEVICE_INFO | GEOLOCATION | WHATSAPP | ANALYTICS.
 * Opt-in explicite (aucun pré-cochage), révocable à tout moment, versionné,
 * preuve d'horodatage + IP/UA à chaque décision. Refus = aucune perte de
 * service. Unique [userId, consentType] = upsert idempotent (pattern D-P8G-4).
 *
 * Révocation → purge des données concernées (fire-and-forget, non bloquant)
 * + purgedAt sur la ligne + filet cron daily `purgeExpiredConsents`
 * (réponse cron enrichie `consentsPurged` — INC-12 préservé : non-bloquant).
 *
 * Sécurité (§7 8D) :
 * - Le consentement est LU côté serveur avant TOUTE collecte (jamais confié
 *   au client) — `hasConsent()` est le seul point de décision.
 * - Audit CONSENT_GRANTED / CONSENT_REVOKED / CONSENT_DATA_PURGED sans valeur
 *   de données personnelles (type + version seulement).
 * - Aucune dépendance npm nouvelle.
 */
import { db } from '@/lib/db'
import { writeAuditLog } from '@/lib/hpp-audit'
import { HttpError } from '@/lib/hpp-errors'

export const CONSENT_TYPES = ['DEVICE_INFO', 'GEOLOCATION', 'WHATSAPP', 'ANALYTICS'] as const
export type ConsentType = (typeof CONSENT_TYPES)[number]

/** Version du texte de consentement — toute évolution → re-consentement UI. */
export const CONSENT_VERSION = '1.0'

/** Texte officiel affiché (portail + wizard inscription) — CompanyConfig overridable. */
export const CONSENT_TEXT_FALLBACK = `Je consens à ce que HPP collecte et traite :
- Les informations de mon appareil (modèle, OS) pour améliorer la sécurité
- Ma localisation lors de l'utilisation pour optimiser le service
- Mon numéro WhatsApp pour la communication
- Mes statistiques d'utilisation pour améliorer l'expérience

Ces données sont utilisées uniquement par HPP et ne sont pas partagées avec des tiers.
Je peux révoquer ce consentement à tout moment dans mon profil.`

export const CONSENT_LABELS: Record<ConsentType, { title: string; description: string }> = {
  DEVICE_INFO: {
    title: 'Informations de l\u2019appareil',
    description: 'Modèle et système d\u2019exploitation, collectés à la connexion pour améliorer la sécurité.',
  },
  GEOLOCATION: {
    title: 'Localisation',
    description: 'Dernière position connue (une seule fois, à votre accord) — jamais de suivi continu.',
  },
  WHATSAPP: {
    title: 'Numéro WhatsApp',
    description: 'Saisi manuellement dans votre profil, utilisé uniquement pour la communication HPP.',
  },
  ANALYTICS: {
    title: 'Statistiques d\u2019utilisation',
    description: 'Compteurs simples (connexions, dernière activité) pour améliorer l\u2019expérience.',
  },
}

export function isConsentType(x: unknown): x is ConsentType {
  return typeof x === 'string' && (CONSENT_TYPES as readonly string[]).includes(x)
}

/** Texte de consentement effectif : CompanyConfig `consent_text_version_1` sinon fallback. */
export async function getConsentText(): Promise<string> {
  try {
    const cfg = await db.companyConfig.findUnique({ where: { key: 'consent_text_version_1' }, select: { value: true } })
    const v = cfg?.value?.trim()
    if (v) return v
  } catch {
    // config indisponible → fallback constant (jamais de 500 pour un texte)
  }
  return CONSENT_TEXT_FALLBACK
}

/** Consentement actif ? (lu côté serveur — seul point de décision avant collecte 8D-2.) */
export async function hasConsent(userId: string, type: ConsentType): Promise<boolean> {
  const row = await db.userConsent.findUnique({
    where: { userId_consentType: { userId, consentType: type } },
    select: { granted: true, revokedAt: true },
  })
  return !!row && row.granted && !row.revokedAt
}

export interface ConsentDecision {
  ip?: string
  userAgent?: string
  actorRole?: string
}

export interface ConsentState {
  consentType: ConsentType
  granted: boolean
  /** true = une décision explicite existe (grant ou refus) — false = jamais décidé. */
  decided: boolean
  grantedAt: Date
  revokedAt: Date | null
  version: string
  purgedAt: Date | null
}

const toState = (r: {
  consentType: string
  granted: boolean
  grantedAt: Date
  revokedAt: Date | null
  version: string
  purgedAt: Date | null
}): ConsentState => ({
  consentType: r.consentType as ConsentType,
  granted: r.granted,
  decided: true,
  grantedAt: r.grantedAt,
  revokedAt: r.revokedAt,
  version: r.version,
  purgedAt: r.purgedAt,
})

/** Les 4 finalités (lignes créées à la volée — défaut : non consenti, jamais pré-coché). */
export async function getUserConsents(userId: string): Promise<ConsentState[]> {
  const rows = await db.userConsent.findMany({ where: { userId }, orderBy: { consentType: 'asc' } })
  return CONSENT_TYPES.map((type) => {
    const row = rows.find((r) => r.consentType === type)
    return row
      ? toState(row)
      : { consentType: type, granted: false, decided: false, grantedAt: new Date(0), revokedAt: null, version: CONSENT_VERSION, purgedAt: null }
  })
}

/** Accorde une finalité : upsert granted=true, efface la révocation précédente. */
export async function grantConsent(userId: string, type: ConsentType, decision: ConsentDecision = {}): Promise<ConsentState> {
  const row = await db.userConsent.upsert({
    where: { userId_consentType: { userId, consentType: type } },
    create: { userId, consentType: type, granted: true, version: CONSENT_VERSION, ipAddress: decision.ip, userAgent: decision.userAgent },
    update: { granted: true, grantedAt: new Date(), revokedAt: null, version: CONSENT_VERSION, ipAddress: decision.ip, userAgent: decision.userAgent },
  })
  await writeAuditLog({
    actorId: userId,
    actorRole: decision.actorRole,
    action: 'CONSENT_GRANTED',
    entity: 'UserConsent',
    entityId: row.id,
    meta: { consentType: type, version: CONSENT_VERSION },
  })
  return toState(row)
}

/**
 * Révoque une finalité : granted=false + revokedAt=now + purge des données
 * concernées (fire-and-forget, non bloquant — filet cron daily en résilience).
 * Sans ligne existante → 404 (on ne révoque pas ce qui n'existe pas — le refus
 * initial passe par refuseAllConsents qui crée la preuve de refus).
 */
export async function revokeConsent(userId: string, type: ConsentType, decision: ConsentDecision = {}): Promise<ConsentState> {
  const existing = await db.userConsent.findUnique({ where: { userId_consentType: { userId, consentType: type } } })
  if (!existing) {
    throw new HttpError(404, 'CONSENT_NOT_FOUND', 'Aucun consentement existant pour cette finalité')
  }
  const row = await db.userConsent.update({
    where: { userId_consentType: { userId, consentType: type } },
    data: { granted: false, revokedAt: new Date() },
  })
  await writeAuditLog({
    actorId: userId,
    actorRole: decision.actorRole,
    action: 'CONSENT_REVOKED',
    entity: 'UserConsent',
    entityId: row.id,
    meta: { consentType: type, version: row.version },
  })
  void purgeConsentData(userId, [type], decision).catch((e) => {
    console.error('[hpp-consent] purge async ignorée (filet cron)', e)
  })
  return toState(row)
}

/** Tout accepter : 4 upserts granted=true en une transaction. */
export async function acceptAllConsents(userId: string, decision: ConsentDecision = {}): Promise<ConsentState[]> {
  const now = new Date()
  const rows = await db.$transaction(
    CONSENT_TYPES.map((type) =>
      db.userConsent.upsert({
        where: { userId_consentType: { userId, consentType: type } },
        create: { userId, consentType: type, granted: true, grantedAt: now, version: CONSENT_VERSION, ipAddress: decision.ip, userAgent: decision.userAgent },
        update: { granted: true, grantedAt: now, revokedAt: null, version: CONSENT_VERSION, ipAddress: decision.ip, userAgent: decision.userAgent },
      }),
    ),
  )
  await writeAuditLog({
    actorId: userId,
    actorRole: decision.actorRole,
    action: 'CONSENT_GRANTED',
    entity: 'UserConsent',
    meta: { consentType: 'ALL', version: CONSENT_VERSION },
  })
  return rows.map(toState)
}

/** Tout refuser : 4 upserts granted=false (preuve de refus horodatée) + purge des données déjà collectées. */
export async function refuseAllConsents(userId: string, decision: ConsentDecision = {}): Promise<ConsentState[]> {
  const now = new Date()
  const rows = await db.$transaction(
    CONSENT_TYPES.map((type) =>
      db.userConsent.upsert({
        where: { userId_consentType: { userId, consentType: type } },
        create: { userId, consentType: type, granted: false, grantedAt: now, revokedAt: now, version: CONSENT_VERSION, ipAddress: decision.ip, userAgent: decision.userAgent },
        update: { granted: false, revokedAt: now },
      }),
    ),
  )
  await writeAuditLog({
    actorId: userId,
    actorRole: decision.actorRole,
    action: 'CONSENT_REVOKED',
    entity: 'UserConsent',
    meta: { consentType: 'ALL', version: CONSENT_VERSION },
  })
  void purgeConsentData(userId, [...CONSENT_TYPES], decision).catch((e) => {
    console.error('[hpp-consent] purge async ignorée (filet cron)', e)
  })
  return rows.map(toState)
}

// ---------- Purge des données concernées (révocation) ----------

const PURGE_FIELD_BY_TYPE: Partial<Record<ConsentType, Record<string, null>>> = {
  DEVICE_INFO: { deviceModel: null, deviceOs: null, lastKnownIp: null },
  GEOLOCATION: { lastKnownLocation: null },
  WHATSAPP: { whatsappNumber: null },
  // ANALYTICS : compteurs simples — aucune donnée comportementale stockée en 8D-1
}

/**
 * Purge les données User correspondant aux finalités révoquées + pose purgedAt.
 * Retourne le nombre de finalités purgées. Async (fire-and-forget depuis
 * revokeConsent) — le cron daily repasse sur purgedAt IS NULL (filet).
 */
export async function purgeConsentData(userId: string, types: ConsentType[], decision: ConsentDecision = {}): Promise<number> {
  let purged = 0
  for (const type of types) {
    // Phase 8D-2 : ANALYTICS → reset des compteurs simples (pas de null sur Int
    // non-nullable). Device/géoloc/WhatsApp → colonnes nullées (ci-dessous).
    if (type === 'ANALYTICS') {
      await db.user.update({
        where: { id: userId },
        data: { analyticsSessionCount: 0, analyticsLastActionAt: null },
      })
    }
    const fields = PURGE_FIELD_BY_TYPE[type]
    if (fields) {
      await db.user.update({ where: { id: userId }, data: fields })
    }
    await db.userConsent.updateMany({
      where: { userId, consentType: type, purgedAt: null },
      data: { purgedAt: new Date() },
    })
    purged++
  }
  await writeAuditLog({
    actorId: userId,
    actorRole: decision.actorRole,
    action: 'CONSENT_DATA_PURGED',
    entity: 'UserConsent',
    meta: { consentTypes: types },
  })
  return purged
}

/**
 * Filet cron daily : purge toute finalité révoquée dont les données n'ont pas
 * encore été purgées (purgedAt IS NULL). Non-bloquant — réponse enrichie
 * `consentsPurged` (INC-12 préservé).
 */
export async function purgeExpiredConsents(): Promise<number> {
  const pending = await db.userConsent.findMany({
    where: { granted: false, revokedAt: { not: null }, purgedAt: null },
    select: { userId: true, consentType: true },
  })
  if (pending.length === 0) return 0
  const byUser = new Map<string, ConsentType[]>()
  for (const p of pending) {
    const list = byUser.get(p.userId) ?? []
    list.push(p.consentType as ConsentType)
    byUser.set(p.userId, list)
  }
  let purged = 0
  for (const [userId, types] of byUser) {
    try {
      await purgeConsentData(userId, types)
      purged += types.length
    } catch (e) {
      // user supprimé entre-temps etc. — marquer purgé pour ne pas boucler
      await db.userConsent.updateMany({
        where: { userId, consentType: { in: types }, purgedAt: null },
        data: { purgedAt: new Date() },
      })
      console.error('[hpp-consent] purge cron partielle', userId, e)
    }
  }
  return purged
}
