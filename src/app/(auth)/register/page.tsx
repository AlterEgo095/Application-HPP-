'use client'

/** /register — inscription client → statut PENDING (approbation staff). */
import { useState, type FormEvent } from 'react'
import { CheckCircle2, Loader2, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export default function RegisterPage() {
  const [form, setForm] = useState({ name: '', email: '', phone: '', company: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  function set(k: keyof typeof form, v: string) {
    setForm((f) => ({ ...f, [k]: v }))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? 'Inscription impossible.')
        return
      }
      setDone(true)
    } catch {
      setError('Erreur réseau. Vérifiez votre connexion.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-[#06122B] via-[#0A1E4D] to-[#0B5FFF] px-4 py-10">
      <div className="hpp-fade-up w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-lg">
            <span className="text-xl font-extrabold tracking-tight text-[#0B5FFF]">HPP</span>
          </div>
          <h1 className="text-2xl font-bold text-white">Créer votre accès client</h1>
          <p className="mt-1 text-sm text-blue-100">Suivez vos expéditions, devis et documents HPP.</p>
        </div>

        <div className="rounded-3xl bg-white p-5 shadow-2xl">
          {done ? (
            <div className="space-y-3 py-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" aria-hidden />
              <h2 className="text-lg font-semibold text-slate-900">Demande envoyée</h2>
              <p className="text-sm text-slate-600">
                Votre compte est en attente d&apos;approbation par l&apos;équipe HPP. Vous serez
                notifié dès son activation — connectez-vous ensuite depuis <a href="/login" className="font-semibold text-[#0B5FFF]">la page de connexion</a>.
              </p>
              {/* Phase 8D-4 (D-P8D-1..4=A) : étape consentement — opt-in explicite,
                  présentée à la 1re connexion (jamais pré-cochée, skippable). */}
              <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
                À votre première connexion, vous pourrez choisir librement vos consentements
                (appareil, localisation, WhatsApp, statistiques) — facultatif, sans perte de service.
              </p>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {(
                [
                  { k: 'name', label: 'Nom complet', type: 'text', ph: 'Jean Mukendi', auto: 'name', req: true },
                  { k: 'email', label: 'Email', type: 'email', ph: 'vous@exemple.com', auto: 'email', req: true },
                  { k: 'phone', label: 'Téléphone', type: 'tel', ph: '+243...', auto: 'tel', req: true },
                  { k: 'company', label: 'Société (optionnel)', type: 'text', ph: '', auto: 'organization', req: false },
                  { k: 'password', label: 'Mot de passe (8 caractères minimum)', type: 'password', ph: '••••••••', auto: 'new-password', req: true },
                ] as const
              ).map((f) => (
                <div key={f.k} className="space-y-1.5">
                  <Label htmlFor={f.k}>{f.label}</Label>
                  <Input
                    id={f.k}
                    type={f.type}
                    autoComplete={f.auto}
                    required={f.req}
                    value={form[f.k]}
                    onChange={(e) => set(f.k, e.target.value)}
                    placeholder={f.ph}
                  />
                </div>
              ))}
              {error && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </p>
              )}
              <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl bg-[#0B5FFF] text-base font-semibold hover:bg-[#0052E0]">
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <UserPlus className="h-5 w-5" />}
                Créer mon accès
              </Button>
              <p className="text-center text-sm text-slate-500">
                Déjà inscrit ?{' '}
                <a href="/login" className="font-semibold text-[#0B5FFF] hover:underline">
                  Se connecter
                </a>
              </p>
            </form>
          )}
        </div>
        <p className="mt-6 text-center text-xs text-blue-200">
          <a href="/" className="underline">Retour à l&apos;accueil</a>
        </p>
      </div>
    </main>
  )
}
