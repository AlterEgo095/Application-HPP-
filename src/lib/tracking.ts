/**
 * Helper de mesure d'audience et de conversion (côté client).
 * - Envoie les événements à l'API interne /api/track (comptage agrégé respectueux de la vie privée).
 * - Alimente window.dataLayer pour une future intégration GTM/GA4 (configurable, sans abonnement payant).
 *
 * Ne collecte pas de données personnelles : seuls le nom de l'événement, l'horodatage
 * et un identifiant de session anonyme (non persistant entre les visites) sont transmis.
 */
import { hppConfig } from './hpp-config';

export type TrackEventName =
  | 'qr_page_view'
  | 'phone_click'
  | 'whatsapp_click'
  | 'email_click'
  | 'service_view'
  | 'destination_click'
  | 'social_click'
  | 'brochure_download'
  | 'vcard_download'
  | 'quote_start'
  | 'quote_submit_success'
  | 'quote_submit_error'
  | 'cta_devis'
  | 'cta_contact';

export interface TrackEventPayload {
  event: TrackEventName;
  source?: string;          // ex. 'qr' (provenance QR) — sans donnée personnelle
  target?: string;          // ex. id du service, plateforme sociale
  meta?: Record<string, string | number | boolean>;
}

function anonymousSessionId(): string {
  // Identifiant de session volatile (non persistant, non lié à une personne).
  if (typeof window === 'undefined') return 'ssr';
  const key = '__hpp_sid';
  let sid = (window as any)[key];
  if (!sid) {
    sid = 's-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    (window as any)[key] = sid;
  }
  return sid;
}

function pushDataLayer(payload: TrackEventPayload) {
  if (typeof window === 'undefined') return;
  (window as any).dataLayer = (window as any).dataLayer || [];
  (window as any).dataLayer.push({ ...payload, sid: anonymousSessionId(), ts: Date.now() });
}

export function track(payload: TrackEventPayload) {
  if (!hppConfig.analytics.enabled) return;
  pushDataLayer(payload);
  // Envoi asynchrone non bloquant (fire-and-forget)
  try {
    const body = JSON.stringify({ ...payload, sid: anonymousSessionId(), ts: Date.now() });
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      navigator.sendBeacon(hppConfig.analytics.trackEndpoint, blob);
    } else {
      fetch(hppConfig.analytics.trackEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    /* silencieux : la mesure ne doit pas bloquer l'UX */
  }
}

/** Marque la provenance QR dans l'URL (?source=qr) pour distinguer scans vs visites directes. */
export function detectQrSource(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  return params.get('source') === 'qr' ? 'qr' : null;
}
