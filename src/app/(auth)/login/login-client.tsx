'use client'

/**
 * /login — authentification à 2 espaces (portail CLIENT vs gestion STAFF).
 * Détection du rôle → redirection. ADMIN : enrôlement/code TOTP à la connexion (D5).
 * Phase 6.5 (D20) : connexion Face ID / empreinte si email mémorisé + device compatible.
 * 8J-fix : `initialMode` vient de `?tab=client|staff` (lu par le Server Component page.tsx).
 */
import { useEffect, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Copy, Loader2, LogIn, ScanFace, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HPPLogo } from '@/components/hpp/logo'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { biometricAvailable, getRememberedWebauthnEmail, loginBiometric, rememberWebauthnEmail } from '@/lib/hpp-webauthn-client'

type Mode = 'client' | 'staff'
type TotpState =
  | { kind: 'required' }
  | { kind: 'enroll'; secret: string; otpauth: string; backupCodes: string[] }

export function LoginForm({ initialMode = 'client' }: { initialMode?: Mode }) {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>(initialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [totp, setTotp] = useState<TotpState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [webauthnReady, setWebauthnReady] = useState(false)
  const [secretCopied, setSecretCopied] = useState(false)

  // Phase 6.5 (D20) : bouton Face ID si email mémorisé + authenticator dispo
  useEffect(() => {
    const email = getRememberedWebauthnEmail()
    if (!email) return
    void biometricAvailable().then((ok) => {
      if (ok) {
        setEmail(email)
        setWebauthnReady(true)
      }
    })
  }, [])

  async function faceIdLogin() {
    const email = getRememberedWebauthnEmail()
    if (!email) return
    setBusy(true)
    setError(null)
    try {
      const r = await loginBiometric(email)
      if (r.ok) {
        toast('Connexion réussie', { description: 'Bienvenue sur votre espace HPP.' })
        router.push(r.redirect ?? '/portail/home')
        router.refresh()
        return
      }
      // Fallback : biométrie échouée → message + focus formulaire classique
      setError(r.error ?? 'Biométrie indisponible — utilisez votre mot de passe.')
      document.getElementById('password')?.focus()
    } finally {
      setBusy(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const endpoint = mode === 'client' ? '/api/auth/portail/login' : '/api/auth/gestion/login'
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) }),
      })
      const data = await res.json()
      // NB : la réponse d'enrôlement TOTP arrive en HTTP 200 avec ok:false dans le corps
      // (aucune session créée) → inspecter le corps AVANT res.ok, sinon la connexion
      // paraît réussie et l'écran d'enrôlement n'apparaît jamais.
      if (data.totpEnrollment) {
        setTotp({ kind: 'enroll', ...data.totpEnrollment })
        setError(data.message)
        return
      }
      if (!res.ok) {
        if (data.totpRequired) {
          setTotp({ kind: 'required' })
          setError(data.error ?? data.message ?? 'Code TOTP requis.')
          return
        }
        setError(data.error ?? 'Connexion impossible.')
        return
      }
      toast('Connexion réussie', { description: 'Bienvenue sur votre espace HPP.' })
      // Phase 6.5 : mémorise l'email pour proposer Face ID au prochain login client
      if (mode === 'client') rememberWebauthnEmail(email)
      router.push(data.redirect ?? (mode === 'client' ? '/portail/home' : '/gestion/dashboard'))
      router.refresh()
    } catch {
      setError('Erreur réseau. Vérifiez votre connexion.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-gray-50 lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Panneau brand — desktop uniquement (split layout Phase 8J §4.2) */}
      <aside className="relative hidden overflow-hidden bg-navy-800 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="hpp-gradient-hero absolute inset-0" aria-hidden="true" />
        <div className="hpp-mesh-world absolute inset-0" aria-hidden="true" />
        <div className="relative">
          <div className="inline-flex items-center gap-3 rounded-2xl hpp-white p-2.5 pr-5 shadow-elevation-2">
            <HPPLogo variant="mark" size={44} />
            <div className="leading-none">
              <p className="hpp-on-white text-sm font-bold tracking-tight text-gray-900">HPP Import-Export</p>
              <p className="hpp-on-white-muted mt-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-gray-500">
                Global Logistics
              </p>
            </div>
          </div>
          <h1 className="mt-12 max-w-lg text-4xl font-bold leading-[1.1] tracking-tight text-white xl:text-5xl">
            Votre cargaison, sous contrôle, de Kinshasa au monde.
          </h1>
          <p className="mt-4 max-w-md text-base leading-relaxed text-blue-100/80">
            Expéditions, devis, documents et suivi — un seul espace sécurisé pour vos opérations
            d&apos;import-export.
          </p>
        </div>
        <div className="relative grid grid-cols-3 gap-3">
          {[
            { value: '15+', label: 'pays desservis' },
            { value: '500+', label: 'colis par an' },
            { value: '24/7', label: 'suivi en ligne' },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-white/15 bg-white/5 p-3 backdrop-blur-sm">
              <p className="text-xl font-bold text-white">{stat.value}</p>
              <p className="mt-0.5 text-[11px] text-blue-100/70">{stat.label}</p>
            </div>
          ))}
        </div>
      </aside>

      {/* Colonne formulaire */}
      <div className="flex min-h-screen flex-col px-4 py-10 sm:px-6 lg:min-h-0 lg:items-center lg:justify-center lg:px-12">
        <div className="hpp-fade-up w-full max-w-md">
          <div className="mb-6 flex flex-col items-center text-center lg:hidden">
            <div className="rounded-2xl bg-white p-2 shadow-elevation-1">
              <HPPLogo variant="mark" size={64} />
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-navy-700">Espace HPP</h1>
            <p className="mt-1 text-sm text-gray-500">Votre plateforme logistique, partout avec vous.</p>
          </div>

          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-elevation-2 sm:p-7">
          {/* Sélecteur d'espace */}
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-full bg-gray-100 p-1" role="tablist" aria-label="Type de compte">
            {(
              [
                { id: 'client', label: 'Client' },
                { id: 'staff', label: 'Équipe HPP' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={mode === t.id}
                onClick={() => {
                  setMode(t.id)
                  setError(null)
                  setTotp(null)
                  setTotpCode('')
                  // Garde l'URL en phase avec l'onglet actif (shallow, sans refetch)
                  window.history.replaceState(null, '', `/login?tab=${t.id}`)
                }}
                className={`rounded-full py-2 text-sm font-semibold transition-colors ${
                  mode === t.id ? 'hpp-white hpp-on-white text-gray-900 shadow-elevation-1' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Phase 6.5 (D20) : connexion biométrique (portail client uniquement) */}
          {webauthnReady && mode === 'client' && !totp && (
            <button
              type="button"
              onClick={faceIdLogin}
              disabled={busy}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-gray-50 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-60"
              aria-label="Se connecter avec Face ID ou l'empreinte"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ScanFace className="h-4 w-4" aria-hidden />}
              Se connecter avec Face ID
            </button>
          )}

          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vous@exemple.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Mot de passe</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>

            {totp && (
              <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                  <ShieldCheck className="h-4 w-4" aria-hidden />
                  Vérification en deux étapes
                </div>
                {totp.kind === 'enroll' && (
                  <div className="space-y-2 text-xs text-amber-900">
                    <p>
                      1. Ajoutez cette clé dans votre application d&apos;authentification —{' '}
                      <span className="font-semibold">aucun scan de QR requis</span> : sur téléphone
                      (Google Authenticator → « + » → « Saisir une clé de configuration ») ou sur PC
                      (extension navigateur « Authenticator »).{' '}
                    </p>
                    <div className="flex items-start gap-1.5">
                      <code className="min-w-0 flex-1 break-all rounded bg-white px-2 py-1 font-mono text-[11px]">{totp.secret}</code>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!navigator.clipboard) {
                            toast('Copie impossible', { description: 'Sélectionnez la clé affichée, puis copiez-la (Ctrl+C).' })
                            return
                          }
                          try {
                            await navigator.clipboard.writeText(totp.secret)
                            setSecretCopied(true)
                            toast('Clé copiée', { description: 'Collez-la dans votre application d’authentification.' })
                            setTimeout(() => setSecretCopied(false), 2000)
                          } catch {
                            toast('Copie impossible', { description: 'Sélectionnez la clé affichée, puis copiez-la (Ctrl+C).' })
                          }
                        }}
                        className="flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100"
                        aria-label="Copier la clé d’authentification"
                      >
                        {secretCopied ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
                        {secretCopied ? 'Copié' : 'Copier'}
                      </button>
                    </div>
                    <p className="break-all text-[10px] text-amber-700">{totp.otpauth}</p>
                    <div>
                      <p className="font-semibold">2. Codes de secours (à conserver) :</p>
                      <div className="mt-1 grid grid-cols-3 gap-1">
                        {totp.backupCodes.map((c) => (
                          <code key={c} className="rounded bg-white px-1.5 py-0.5 text-center font-mono">{c}</code>
                        ))}
                      </div>
                      <p className="mt-1 text-[10px] text-amber-700">
                        Sans téléphone : saisissez directement l&apos;un de ces codes dans le champ ci-dessous —
                        il est accepté à la place du code à 6 chiffres.
                      </p>
                    </div>
                  </div>
                )}
                <Input
                  inputMode="numeric"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="Code à 6 chiffres ou code de secours"
                  aria-label="Code TOTP"
                />
              </div>
            )}

            {error && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
                {error}
              </p>
            )}

            <Button type="submit" disabled={busy} className="h-11 w-full text-base">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <LogIn className="h-5 w-5" />}
              Se connecter
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-gray-600">
            Pas encore de compte client ?{' '}
            <a href="/register" className="whitespace-nowrap font-semibold text-navy-600 hover:underline">
              Créer un accès
            </a>
          </p>
          </div>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-gray-500">
            <ShieldCheck className="h-3.5 w-3.5 text-navy-500" aria-hidden="true" />
            Sécurisé par HPP · Kinshasa, RDC ·{' '}
            <a href="/" className="font-medium text-navy-600 hover:underline">
              retour à l&apos;accueil
            </a>
          </p>
        </div>
      </div>
    </main>
  )
}
