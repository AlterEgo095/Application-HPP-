'use client'

/**
 * Phase 8D-2 (D-P8D-3=A) — hook géolocalisation portail.
 *
 * Contrat RGPD strict :
 * - Consentement GEOLOCATION vérifié CÔTÉ SERVEUR (GET /api/portail/profile/consent)
 *   avant toute demande au navigateur — jamais de demande sans consentement.
 * - UNE position volontaire (getCurrentPosition) — JAMAIS de watchPosition /
 *   polling GPS (tracking continu interdit).
 * - Refus navigateur → toast discret « Localisation non disponible », aucun
 *   blocage, aucune re-demande automatique.
 * - 1 seule fois par session : sessionStorage `geo_session_done` + localStorage
 *   `geo_collected_at` (horodatage SEULEMENT — aucune coordonnée côté client,
 *   pas de PII en localStorage).
 */
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/hpp-client'

const LS_KEY = 'geo_collected_at'
const SS_KEY = 'geo_session_done'

export type GeoResult = 'sent' | 'consent_missing' | 'denied' | 'unavailable' | 'already'

interface ConsentRow {
  consentType: string
  granted: boolean
  revokedAt: string | null
}

function geoSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.geolocation
}

/**
 * Demande UNE position au navigateur et l'envoie au serveur (si consentement).
 * `manual` = déclenché explicitement par le bouton « Actualiser » du profil
 * (bypass du garde localStorage, reste soumis au consentement serveur).
 */
export async function requestLocationOnce(manual = false): Promise<GeoResult> {
  if (!geoSupported()) return 'unavailable'
  try {
    const d = await api<{ consents: ConsentRow[] }>('/api/portail/profile/consent')
    const geo = d.consents.find((c) => c.consentType === 'GEOLOCATION')
    if (!geo || !geo.granted || geo.revokedAt) return 'consent_missing'
  } catch {
    return 'consent_missing' // session expirée / indisponible — silencieux
  }
  if (!manual) {
    try {
      if (sessionStorage.getItem(SS_KEY) || localStorage.getItem(LS_KEY)) return 'already'
      sessionStorage.setItem(SS_KEY, new Date().toISOString())
    } catch {
      // storage indisponible (mode privé strict) — on continue quand même
    }
  }
  return new Promise<GeoResult>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await api('/api/portail/profile/location', {
            method: 'POST',
            body: JSON.stringify({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
            }),
          })
          try {
            localStorage.setItem(LS_KEY, new Date().toISOString())
          } catch {
            // storage indisponible — collecte quand même effectuée côté serveur
          }
          resolve('sent')
        } catch {
          resolve('denied')
        }
      },
      () => resolve('denied'),
      { timeout: 10_000, maximumAge: 0, enableHighAccuracy: false },
    )
  })
}

/**
 * Hook /portail/home — tente la collecte UNE fois par session, silencieux en
 * cas de refus navigateur (toast discret, aucun blocage, aucune re-demande).
 */
export function useGeolocationConsent(): void {
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void requestLocationOnce(false).then((r) => {
      if (r === 'sent') toast.success('Position enregistrée — merci')
      else if (r === 'denied') toast('Localisation non disponible', { description: 'Vous pouvez réessayer depuis votre profil.' })
      // consent_missing / unavailable / already : totalement silencieux
    })
  }, [])
}
