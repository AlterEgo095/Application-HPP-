'use client'

/**
 * BiometricPrompt (Phase 6.5, D20) — enrôlement Face ID / empreinte sur la page profil.
 * Détecte l'authenticator de plateforme ; si indisponible → message clair, formulaire
 * classique inchangé (fallback testable sur desktop).
 */
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Fingerprint, Loader2, Plus, ScanFace } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { biometricAvailable, registerBiometric } from '@/lib/hpp-webauthn-client'
import { fmtDateTime } from '@/lib/hpp-client'

interface CredentialRow {
  id: string
  deviceName: string | null
  transports: string | null
  createdAt: string
  lastUsedAt: string | null
}

export function BiometricPrompt({ onChanged }: { onChanged?: () => void }) {
  const [available, setAvailable] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    void biometricAvailable().then((v) => {
      if (alive) setAvailable(v)
    })
    return () => {
      alive = false
    }
  }, [])

  const enroll = useCallback(async () => {
    setBusy(true)
    try {
      const r = await registerBiometric()
      if (r.ok) {
        toast.success('Face ID / empreinte activé', { description: 'Vous pourrez vous connecter avec votre biométrie.' })
        onChanged?.()
      } else {
        toast.error(r.error ?? 'Activation impossible')
      }
    } finally {
      setBusy(false)
    }
  }, [onChanged])

  if (available === false) {
    return (
      <p className="mt-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600" role="note">
        Biométrie non disponible sur cet appareil — la connexion par mot de passe reste inchangée.
      </p>
    )
  }

  return (
    <Button
      type="button"
      onClick={enroll}
      disabled={busy}
      variant="outline"
      className="mt-3 w-full rounded-xl"
      aria-label="Activer Face ID ou l'empreinte digitale"
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : available === true ? <ScanFace className="h-4 w-4" aria-hidden /> : <Fingerprint className="h-4 w-4" aria-hidden />}
      {busy ? 'Suivez les instructions…' : 'Activer Face ID / empreinte'}
    </Button>
  )
}

/** Liste des clés biométriques enregistrées (profil → section Sécurité). */
export function WebAuthnCredentials({ items, onChanged }: { items: CredentialRow[]; onChanged: () => void }) {
  const [confirmId, setConfirmId] = useState<string | null>(null)

  async function remove(id: string) {
    try {
      const res = await fetch(`/api/portail/profile/webauthn/credentials/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        toast.error('Suppression impossible')
        return
      }
      toast.success('Clé biométrique retirée')
      onChanged()
    } finally {
      setConfirmId(null)
    }
  }

  if (items.length === 0) {
    return <p className="mt-2 text-xs text-slate-500">Aucune clé biométrique enregistrée pour ce compte.</p>
  }

  return (
    <ul className="mt-2 space-y-2" aria-label="Clés biométriques enregistrées">
      {items.map((c) => (
        <li key={c.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
          <div className="min-w-0 text-sm">
            <p className="truncate font-medium text-slate-800">{c.deviceName ?? 'Appareil'}</p>
            <p className="text-xs text-slate-500">
              ajoutée {fmtDateTime(c.createdAt)}{c.lastUsedAt ? ` · dernière utilisation ${fmtDateTime(c.lastUsedAt)}` : ' · jamais utilisée'}
            </p>
          </div>
          {confirmId === c.id ? (
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => remove(c.id)} className="rounded-lg bg-red-600 px-2 py-1 text-xs font-semibold text-white">
                Confirmer
              </button>
              <button type="button" onClick={() => setConfirmId(null)} className="rounded-lg px-2 py-1 text-xs text-slate-500">
                Annuler
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmId(c.id)}
              aria-label={`Retirer la clé ${c.deviceName ?? ''}`}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
            >
              <Plus className="hidden" aria-hidden />
              Retirer
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
