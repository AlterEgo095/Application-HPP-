/**
 * Phase 8D-2 — Tracking users CONDITIONNEL (D-P8D-2/3/4 = A).
 *
 * Principe cardinal : le consentement est LU CÔTÉ SERVEUR via hasConsent()
 * avant TOUTE écriture — jamais confié au client (hpp-consent.ts §sécurité).
 * Aucune collecte sans consentement actif → no-op silencieux + log
 * TRACKING_SKIPPED_NO_CONSENT (le refus n'entraîne aucune perte de service).
 *
 * Périmètre collecté (dernière valeur seulement, jamais de tracking continu) :
 * - DEVICE_INFO  : deviceModel + deviceOs (parseur UA in-house, 0 dépendance)
 *                  + lastKnownIp (IP la plus récente, même finalité sécurité)
 * - GEOLOCATION  : lastKnownLocation JSON {lat,lng,accuracy,at} — UNE position
 *                  volontaire du client, jamais de polling GPS
 * - WHATSAPP     : numéro saisi MANUELLEMENT dans le profil (validation E.164)
 * - ANALYTICS    : compteur simple de sessions + dernière activité (aucune
 *                  donnée comportementale)
 *
 * Révocation → purge immédiate des données concernées (purgeUserData →
 * purgeConsentData, filet cron daily en résilience — INC-12 préservé).
 * Audit DATA_COLLECTED (type SEULEMENT — jamais la valeur PII), WHATSAPP_UPDATED,
 * DATA_ERASED. Zéro dépendance npm nouvelle.
 */
import { db } from '@/lib/db'
import { hasConsent, getUserConsents, purgeConsentData, refuseAllConsents, type ConsentType, type ConsentDecision } from '@/lib/hpp-consent'
import { writeAuditLog } from '@/lib/hpp-audit'
import { HttpError } from '@/lib/hpp-errors'

/** E.164 international : option +, premier chiffre 1-9, 7 à 15 chiffres au total. */
export const WHATSAPP_REGEX = /^\+?[1-9]\d{6,14}$/

export type TrackingDecision = ConsentDecision

// ---------- Parseur UA in-house (0 dépendance npm — contrainte bundle) ----------

export interface ParsedDevice {
  deviceModel: string
  deviceOs: string
}

/**
 * Parse le User-Agent → { deviceModel, deviceOs }. Best-effort : le UA ne
 * révèle jamais le modèle commercial exact (iOS le masque, Android expose
 * parfois le code produit) — on retourne ce qui est fiable, sinon "inconnu".
 */
export function parseUserAgent(ua: string | null | undefined): ParsedDevice {
  const s = (ua ?? '').trim().slice(0, 300)
  if (!s) return { deviceModel: 'Appareil inconnu', deviceOs: 'OS inconnu' }

  // iOS / iPadOS : "CPU iPhone OS 17_4 like Mac OS X"
  const ios = s.match(/(?:iPhone|iPad|iPod)\s+OS\s+([\d_]+)/i)
  if (ios) {
    const ver = ios[1].replace(/_/g, '.')
    const model = /iPad|iPod/i.test(ios[0]) ? 'iPad' : 'iPhone'
    return { deviceModel: model, deviceOs: `iOS ${ver}` }
  }
  if (/iPhone/i.test(s)) return { deviceModel: 'iPhone', deviceOs: 'iOS' }
  if (/iPad/i.test(s)) return { deviceModel: 'iPad', deviceOs: 'iPadOS' }

  // Android : "Android 14; SM-A546B Build/UP1A..." (code produit si présent)
  const and = s.match(/Android\s+([\d.]+)/i)
  if (and) {
    let model = 'Appareil Android'
    const seg = s.match(/Android\s+[\d.]+;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?\s*(?:;|\))/i)
    const m = seg?.[1]?.trim().replace(/\s+/g, ' ')
    if (m && !/^(wv|linux|u|k)$/i.test(m)) model = m
    return { deviceModel: model, deviceOs: `Android ${and[1]}` }
  }

  // Windows : "Windows NT 10.0" (NT 10.0 = 10 ou 11 — indistinguables en UA)
  const win = s.match(/Windows\s+NT\s+([\d.]+)/i)
  if (win) return { deviceModel: 'PC Windows', deviceOs: Number(win[1]) >= 10 ? 'Windows 10+' : `Windows ${win[1]}` }

  // macOS : "Mac OS X 10_15_7"
  const mac = s.match(/Mac\s+OS\s+X\s+([\d_]+)/i)
  if (mac) return { deviceModel: 'Mac', deviceOs: `macOS ${mac[1].replace(/_/g, '.')}` }
  if (/Macintosh|Mac OS/i.test(s)) return { deviceModel: 'Mac', deviceOs: 'macOS' }

  // Linux générique
  if (/Linux|X11/i.test(s)) return { deviceModel: 'PC Linux', deviceOs: 'Linux' }

  return { deviceModel: 'Appareil inconnu', deviceOs: 'OS inconnu' }
}

// ---------- Collecte (toujours : consentement vérifié côté serveur) ----------

/**
 * Collecte device info au login (CLIENT seulement — hook login route).
 * Fire-and-forget côté appelant : jamais bloquant, jamais lancé sans consent.
 * Retourne true si écriture effectuée, false si skip (pas de consentement / UA vide).
 */
export async function collectDeviceInfo(userId: string, userAgent: string | null | undefined, decision: TrackingDecision = {}): Promise<boolean> {
  if (!(await hasConsent(userId, 'DEVICE_INFO'))) {
    console.log(`[hpp-tracking] TRACKING_SKIPPED_NO_CONSENT DEVICE_INFO user=${userId}`)
    return false
  }
  if (!userAgent?.trim()) return false
  const { deviceModel, deviceOs } = parseUserAgent(userAgent)
  await db.user.update({
    where: { id: userId },
    data: { deviceModel, deviceOs, ...(decision.ip ? { lastKnownIp: decision.ip } : {}) },
  })
  await writeAuditLog({
    actorId: userId,
    actorRole: decision.actorRole,
    action: 'DATA_COLLECTED',
    entity: 'User',
    entityId: userId,
    meta: { type: 'DEVICE_INFO' }, // type seulement — jamais la valeur PII
  })
  return true
}

export interface LocationPayload {
  lat: number
  lng: number
  accuracy: number | null
  at: string
}

/**
 * Stocke la DERNIÈRE position connue (une seule, volontaire, fournie par le
 * navigateur du client — jamais de suivi continu ni de polling). Consentement
 * GEOLOCATION obligatoire sinon no-op silencieux.
 */
export async function collectLocation(
  userId: string,
  lat: number,
  lng: number,
  accuracy: number | null | undefined,
  decision: TrackingDecision = {},
): Promise<boolean> {
  if (!(await hasConsent(userId, 'GEOLOCATION'))) {
    console.log(`[hpp-tracking] TRACKING_SKIPPED_NO_CONSENT GEOLOCATION user=${userId}`)
    return false
  }
  // Validation serveur (jamais confiance au client) — bornes géographiques.
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new HttpError(400, 'INVALID_LAT', 'Latitude invalide')
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) throw new HttpError(400, 'INVALID_LNG', 'Longitude invalide')
  if (accuracy !== null && accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100_000)) {
    throw new HttpError(400, 'INVALID_ACCURACY', 'Précision invalide')
  }
  const payload: LocationPayload = {
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
    accuracy: accuracy === null || accuracy === undefined ? null : Math.round(accuracy),
    at: new Date().toISOString(),
  }
  await db.user.update({ where: { id: userId }, data: { lastKnownLocation: JSON.stringify(payload) } })
  await writeAuditLog({
    actorId: userId,
    actorRole: decision.actorRole,
    action: 'DATA_COLLECTED',
    entity: 'User',
    entityId: userId,
    meta: { type: 'GEOLOCATION' }, // pas de coordonnées dans l'audit (quasi-PII)
  })
  return true
}

/**
 * Numéro WhatsApp saisi MANUELLEMENT dans le profil (D-P8D-4=A — jamais de
 * scraping). Consentement WHATSAPP obligatoire (403 explicite — l'UI oriente
 * vers /portail/profile/consent) + format E.164 (400 sinon).
 */
export async function setWhatsAppNumber(userId: string, number: string, decision: TrackingDecision = {}): Promise<boolean> {
  if (!(await hasConsent(userId, 'WHATSAPP'))) {
    throw new HttpError(403, 'CONSENT_REQUIRED', 'Consentement WhatsApp requis — activez-le dans Gérer mes consentements')
  }
  const normalized = number.trim()
  if (!WHATSAPP_REGEX.test(normalized)) {
    throw new HttpError(400, 'INVALID_WHATSAPP', 'Format invalide — utilisez le format international (+243...)')
  }
  await db.user.update({ where: { id: userId }, data: { whatsappNumber: normalized } })
  await writeAuditLog({
    actorId: userId,
    actorRole: decision.actorRole,
    action: 'WHATSAPP_UPDATED',
    entity: 'User',
    entityId: userId,
    meta: { updated: true }, // jamais la valeur du numéro
  })
  return true
}

/**
 * Incrémente le compteur de sessions (ANALYTICS). No-op silencieux sans
 * consentement. Compteur simple — aucune donnée comportementale stockée.
 */
export async function trackSession(userId: string, decision: TrackingDecision = {}): Promise<boolean> {
  if (!(await hasConsent(userId, 'ANALYTICS'))) {
    console.log(`[hpp-tracking] TRACKING_SKIPPED_NO_CONSENT ANALYTICS user=${userId}`)
    return false
  }
  await db.user.update({
    where: { id: userId },
    data: { analyticsSessionCount: { increment: 1 }, analyticsLastActionAt: new Date() },
  })
  return true
}

// ---------- Transparence RGPD (profil — "Données collectées") ----------

export interface CollectedData {
  device: { model: string; os: string } | null
  location: LocationPayload | null
  whatsapp: string | null
  analytics: { sessionCount: number; lastActionAt: string | null }
  consents: Record<ConsentType, boolean>
}

/** Ce que HPP détient sur ce user — alimente la section transparence du profil. */
export async function getCollectedData(userId: string): Promise<CollectedData> {
  const [user, consents] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: {
        deviceModel: true,
        deviceOs: true,
        lastKnownLocation: true,
        whatsappNumber: true,
        analyticsSessionCount: true,
        analyticsLastActionAt: true,
        lastLoginAt: true,
      },
    }),
    getUserConsents(userId),
  ])
  let location: LocationPayload | null = null
  if (user?.lastKnownLocation) {
    try {
      const p = JSON.parse(user.lastKnownLocation) as Partial<LocationPayload>
      if (typeof p.lat === 'number' && typeof p.lng === 'number') {
        location = { lat: p.lat, lng: p.lng, accuracy: typeof p.accuracy === 'number' ? p.accuracy : null, at: typeof p.at === 'string' ? p.at : new Date(0).toISOString() }
      }
    } catch {
      location = null
    }
  }
  const granted = (t: ConsentType) => consents.some((c) => c.consentType === t && c.granted && !c.revokedAt)
  return {
    device: user?.deviceModel && user?.deviceOs ? { model: user.deviceModel, os: user.deviceOs } : null,
    location,
    whatsapp: user?.whatsappNumber ?? null,
    analytics: {
      sessionCount: user?.analyticsSessionCount ?? 0,
      lastActionAt: user?.analyticsLastActionAt ? user.analyticsLastActionAt.toISOString() : null,
    },
    consents: {
      DEVICE_INFO: granted('DEVICE_INFO'),
      GEOLOCATION: granted('GEOLOCATION'),
      WHATSAPP: granted('WHATSAPP'),
      ANALYTICS: granted('ANALYTICS'),
    },
  }
}

// ---------- Purge (révocation / droit à l'effacement) ----------

/** Purge les données d'UNE finalité (délègue à purgeConsentData — chemin unique, filet cron compatible). */
export async function purgeUserData(userId: string, type: ConsentType, decision: TrackingDecision = {}): Promise<number> {
  return purgeConsentData(userId, [type], decision)
}

/**
 * Droit à l'effacement TOTAL (DELETE /api/portail/profile/data) : purge toutes
 * les données collectées (device, géoloc, WhatsApp, compteurs analytics) +
 * pose la preuve de refus pour les 4 finalités (refuseAllConsents — preuve
 * horodatée + purgedAt + audits CONSENT_*). Audit DATA_ERASED (scope ALL).
 */
export async function wipeAllCollectedData(userId: string, decision: TrackingDecision = {}): Promise<void> {
  await db.user.update({
    where: { id: userId },
    data: {
      deviceModel: null,
      deviceOs: null,
      lastKnownLocation: null,
      whatsappNumber: null,
      analyticsSessionCount: 0,
      analyticsLastActionAt: null,
    },
  })
  // Preuve de refus horodatée sur les 4 finalités (audits CONSENT_REVOKED/ALL
  // + purge async interne en filet) puis purge SYNCHRONE (purgedAt posé avant
  // la réponse — le droit à l'effacement est effectif immédiatement).
  await refuseAllConsents(userId, decision)
  await purgeConsentData(userId, ['DEVICE_INFO', 'GEOLOCATION', 'WHATSAPP', 'ANALYTICS'], decision)
  await writeAuditLog({
    actorId: userId,
    actorRole: decision.actorRole,
    action: 'DATA_ERASED',
    entity: 'User',
    entityId: userId,
    meta: { scope: 'ALL' },
  })
}
