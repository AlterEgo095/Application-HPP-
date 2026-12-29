/**
 * Phase 7.8 — coverage hpp-webauthn-client (client biométrie navigateur) :
 * biometricAvailable (PublicKeyCredential absent/présent/erreur), registerBiometric
 * (options KO, vérification KO, erreurs NotAllowedError/InvalidStateError, succès),
 * loginBiometric (options KO, vérification KO, redirect défaut/custom, annulation),
 * mémorisation email (localStorage absent/stub). @simplewebauthn/browser mocké.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const swbMock = vi.hoisted(() => ({
  startRegistration: vi.fn(),
  startAuthentication: vi.fn(),
}))

vi.mock('@simplewebauthn/browser', () => swbMock)

import {
  biometricAvailable,
  forgetWebauthnEmail,
  getRememberedWebauthnEmail,
  loginBiometric,
  registerBiometric,
  rememberWebauthnEmail,
} from '@/lib/hpp-webauthn-client'

// ---------- localStorage stub ----------
function installLocalStorage(): Map<string, string> {
  const map = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
      clear: () => map.clear(),
    },
    configurable: true,
    writable: true,
  })
  return map
}

function jsonRes(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status })
}

beforeEach(() => {
  swbMock.startRegistration.mockReset()
  swbMock.startAuthentication.mockReset()
  delete (globalThis as { localStorage?: unknown }).localStorage
  delete (globalThis as { window?: unknown }).window
  delete (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential
  vi.restoreAllMocks()
})

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage
  delete (globalThis as { window?: unknown }).window
  delete (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential
  vi.unstubAllGlobals()
})

describe('biometricAvailable (Phase 7.8)', () => {
  it('window absent → false', async () => {
    expect(await biometricAvailable()).toBe(false)
  })

  it('PublicKeyCredential absent → false', async () => {
    Object.defineProperty(globalThis, 'window', { value: {}, configurable: true, writable: true })
    expect(await biometricAvailable()).toBe(false)
  })

  it('authenticator plateforme disponible → true', async () => {
    Object.defineProperty(globalThis, 'window', {
      value: {
        PublicKeyCredential: { isUserVerifyingPlatformAuthenticatorAvailable: async () => true },
      },
      configurable: true,
      writable: true,
    })
    expect(await biometricAvailable()).toBe(true)
  })

  it('authenticator indisponible (false) → false', async () => {
    Object.defineProperty(globalThis, 'window', {
      value: {
        PublicKeyCredential: { isUserVerifyingPlatformAuthenticatorAvailable: async () => false },
      },
      configurable: true,
      writable: true,
    })
    expect(await biometricAvailable()).toBe(false)
  })

  it('détection qui lève → false (jamais de throw)', async () => {
    Object.defineProperty(globalThis, 'window', {
      value: {
        PublicKeyCredential: {
          isUserVerifyingPlatformAuthenticatorAvailable: async () => {
            throw new Error('broken')
          },
        },
      },
      configurable: true,
      writable: true,
    })
    expect(await biometricAvailable()).toBe(false)
  })
})

describe('registerBiometric (Phase 7.8)', () => {
  it('options KO (401 + { error }) → erreur renvoyée', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ error: 'Session expirée' }, 401)))
    const r = await registerBiometric()
    expect(r).toEqual({ ok: false, error: 'Session expirée' })
  })

  it('options KO sans JSON → message générique', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('pas du json', { status: 500 })))
    const r = await registerBiometric()
    expect(r).toEqual({ ok: false, error: 'Impossible de démarrer l\u2019enrôlement' })
  })

  it('attestation refusée par l’appareil → NotAllowedError → message dédié', async () => {
    const fetchMock = vi.fn(async () => jsonRes({ publicKey: { challenge: 'x' } }))
    vi.stubGlobal('fetch', fetchMock)
    swbMock.startRegistration.mockRejectedValue(Object.assign(new Error('user cancelled'), { name: 'NotAllowedError' }))
    const r = await registerBiometric()
    expect(r).toEqual({ ok: false, error: 'Biométrie annulée ou refusée sur l\u2019appareil.' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('clé déjà enregistrée → InvalidStateError → message dédié', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({})))
    swbMock.startRegistration.mockRejectedValue(Object.assign(new Error('dup'), { name: 'InvalidStateError' }))
    const r = await registerBiometric()
    expect(r).toEqual({ ok: false, error: 'Cette clé est déjà enregistrée sur cet appareil.' })
  })

  it('vérification serveur KO → message du serveur', async () => {
    let call = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        call++
        return call === 1 ? jsonRes({ optionsJSON: { challenge: 'c' } }) : jsonRes({ message: 'Attestation invalide' }, 400)
      }),
    )
    swbMock.startRegistration.mockResolvedValue({ id: 'att-1' })
    const r = await registerBiometric()
    expect(r).toEqual({ ok: false, error: 'Attestation invalide' })
  })

  it('enrôlement complet OK : POST options → startRegistration → POST verify', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/portail/profile/webauthn/register/options') return jsonRes({ challenge: 'abc' })
      return jsonRes({ ok: true })
    })
    vi.stubGlobal('fetch', fetchMock)
    swbMock.startRegistration.mockResolvedValue({ id: 'cred-1', response: {} })
    const r = await registerBiometric()
    expect(r).toEqual({ ok: true })
    const [verifyUrl, verifyInit] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(verifyUrl).toBe('/api/portail/profile/webauthn/register/verify')
    expect(JSON.parse(verifyInit.body as string)).toEqual({ id: 'cred-1', response: {} })
  })
})

describe('loginBiometric (Phase 7.8)', () => {
  it('options KO → erreur du serveur', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ error: 'Aucune clé enregistrée' }, 404)))
    const r = await loginBiometric('client@hpph.net')
    expect(r).toEqual({ ok: false, error: 'Aucune clé enregistrée' })
  })

  it('vérification KO → erreur du serveur', async () => {
    let call = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        call++
        return call === 1 ? jsonRes({ optionsJSON: { challenge: 'c' } }) : jsonRes({ message: 'Assertion invalide' }, 400)
      }),
    )
    swbMock.startAuthentication.mockResolvedValue({ id: 'assert-1' })
    const r = await loginBiometric('client@hpph.net')
    expect(r).toEqual({ ok: false, error: 'Assertion invalide' })
  })

  it('connexion OK → redirect par défaut /portail/home', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/portail/profile/webauthn/login/options') return jsonRes({ optionsJSON: { challenge: 'c' } })
      return jsonRes({})
    })
    vi.stubGlobal('fetch', fetchMock)
    swbMock.startAuthentication.mockResolvedValue({ id: 'assert-1' })
    const r = await loginBiometric('CLIENT@hpph.net')
    expect(r).toEqual({ ok: true, redirect: '/portail/home' })
    const [optsUrl, optsInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(optsUrl).toBe('/api/portail/profile/webauthn/login/options')
    // l'email est transmis tel quel (la normalisation lowercase n'est faite que par rememberWebauthnEmail)
    expect(JSON.parse(optsInit.body as string)).toEqual({ email: 'CLIENT@hpph.net' })
  })

  it('redirect custom du serveur respecté', async () => {
    let call = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        call++
        return call === 1 ? jsonRes({}) : jsonRes({ redirect: '/portail/invoices' })
      }),
    )
    swbMock.startAuthentication.mockResolvedValue({ id: 'assert-2' })
    const r = await loginBiometric('x@y.z')
    expect(r).toEqual({ ok: true, redirect: '/portail/invoices' })
  })

  it('annulation utilisateur → NotAllowedError → message dédié', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({})))
    swbMock.startAuthentication.mockRejectedValue(Object.assign(new Error('cancel'), { name: 'NotAllowedError' }))
    const r = await loginBiometric('x@y.z')
    expect(r).toEqual({ ok: false, error: 'Biométrie annulée ou refusée sur l\u2019appareil.' })
  })

  it('erreur inattendue → message brut', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({})))
    swbMock.startAuthentication.mockRejectedValue(new Error('réseau rompu'))
    const r = await loginBiometric('x@y.z')
    expect(r).toEqual({ ok: false, error: 'réseau rompu' })
  })
})

describe('email mémorisé (Phase 7.8)', () => {
  it('remember → get (lowercase) → forget ; localStorage absent → best effort', () => {
    installLocalStorage()
    rememberWebauthnEmail('Client@HPPH.net')
    expect(getRememberedWebauthnEmail()).toBe('client@hpph.net')
    forgetWebauthnEmail()
    expect(getRememberedWebauthnEmail()).toBeNull()

    forgetWebauthnEmail() // double suppression sans erreur
    expect(getRememberedWebauthnEmail()).toBeNull()
  })

  it('email vide → rien de mémorisé', () => {
    installLocalStorage()
    rememberWebauthnEmail('')
    expect(getRememberedWebauthnEmail()).toBeNull()
  })

  it('localStorage indisponible → aucune exception', () => {
    expect(() => rememberWebauthnEmail('a@b.c')).not.toThrow()
    expect(getRememberedWebauthnEmail()).toBeNull()
    expect(() => forgetWebauthnEmail()).not.toThrow()
  })

  it('localStorage qui lève → aucun exception (best effort)', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => {
          throw new Error('quota')
        },
        setItem: () => {
          throw new Error('quota')
        },
        removeItem: () => {
          throw new Error('quota')
        },
      },
      configurable: true,
      writable: true,
    })
    expect(() => rememberWebauthnEmail('a@b.c')).not.toThrow()
    expect(getRememberedWebauthnEmail()).toBeNull()
    expect(() => forgetWebauthnEmail()).not.toThrow()
  })
})
