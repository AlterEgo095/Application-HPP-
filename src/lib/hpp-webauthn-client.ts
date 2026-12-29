'use client'

/**
 * Client WebAuthn (Phase 6.5, D20) — Face ID / empreinte côté navigateur.
 * @simplewebauthn/browser v14. Le challenge est TOUJOURS généré et vérifié
 * côté serveur (hpp-webauthn.ts) — le client ne stocke que l'email mémorisé
 * pour proposer le bouton Face ID sur /login.
 */
import { startRegistration, startAuthentication } from '@simplewebauthn/browser'

const REMEMBER_KEY = 'hpp_webauthn_email'

/** True si un authenticator de plateforme (Face ID / empreinte / Windows Hello) est disponible. */
export async function biometricAvailable(): Promise<boolean> {
  try {
    if (typeof window === 'undefined' || !window.PublicKeyCredential) return false
    const available = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
    return Boolean(available)
  } catch {
    return false
  }
}

export interface WebAuthnResult {
  ok: boolean
  error?: string
}

/** Enrôlement biométrique (appelé depuis /portail/profile, session active requise). */
export async function registerBiometric(): Promise<WebAuthnResult> {
  try {
    const res = await fetch('/api/portail/profile/webauthn/register/options', { method: 'POST' })
    if (!res.ok) {
      const d = await res.json().catch(() => ({}))
      return { ok: false, error: d.error ?? 'Impossible de démarrer l\u2019enrôlement' }
    }
    const optionsJSON = await res.json()
    const attestation = await startRegistration({ optionsJSON })
    const verify = await fetch('/api/portail/profile/webauthn/register/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(attestation),
    })
    if (!verify.ok) {
      const d = await verify.json().catch(() => ({}))
      return { ok: false, error: d.message ?? d.error ?? 'Vérification échouée' }
    }
    return { ok: true }
  } catch (e) {
    const err = e as { name?: string; message?: string }
    if (err.name === 'NotAllowedError') return { ok: false, error: 'Biométrie annulée ou refusée sur l\u2019appareil.' }
    if (err.name === 'InvalidStateError') return { ok: false, error: 'Cette clé est déjà enregistrée sur cet appareil.' }
    return { ok: false, error: err.message ?? 'Erreur biométrique' }
  }
}

/** Login biométrique (appelé depuis /login — route publique). */
export async function loginBiometric(email: string): Promise<WebAuthnResult & { redirect?: string }> {
  try {
    const res = await fetch('/api/portail/profile/webauthn/login/options', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    })
    if (!res.ok) {
      const d = await res.json().catch(() => ({}))
      return { ok: false, error: d.message ?? d.error ?? 'Connexion biométrique indisponible' }
    }
    const optionsJSON = await res.json()
    const assertion = await startAuthentication({ optionsJSON })
    const verify = await fetch('/api/portail/profile/webauthn/login/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(assertion),
    })
    const d = await verify.json().catch(() => ({}))
    if (!verify.ok) return { ok: false, error: d.message ?? d.error ?? 'Vérification échouée' }
    return { ok: true, redirect: d.redirect ?? '/portail/home' }
  } catch (e) {
    const err = e as { name?: string; message?: string }
    if (err.name === 'NotAllowedError') return { ok: false, error: 'Biométrie annulée ou refusée sur l\u2019appareil.' }
    return { ok: false, error: err.message ?? 'Erreur biométrique' }
  }
}

/** Mémorise l'email du dernier login réussi (fallback : formulaire classique inchangé). */
export function rememberWebauthnEmail(email: string) {
  try {
    if (email) localStorage.setItem(REMEMBER_KEY, email.toLowerCase())
  } catch {
    // localStorage indisponible — best effort
  }
}

export function getRememberedWebauthnEmail(): string | null {
  try {
    return localStorage.getItem(REMEMBER_KEY)
  } catch {
    return null
  }
}

export function forgetWebauthnEmail() {
  try {
    localStorage.removeItem(REMEMBER_KEY)
  } catch {
    // no-op
  }
}
