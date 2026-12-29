'use client'

/** DedupeDialog (Phase 2 §3.3) — conversion avec 3 options radio après recherche auto. */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { BottomSheet } from '@/components/hpp/bottom-sheet'

export interface ConvertMatches {
  clientByEmail: { id: string; name: string; email?: string | null } | null
  clientByPhone: { id: string; name: string; phone?: string | null } | null
  otherRequests: { id: string; reference: string; name: string; status: string }[]
}

export function DedupeDialog({
  open,
  onOpenChange,
  reference,
  matches,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  reference: string
  matches: ConvertMatches | null
  onConfirm: (decision: { mode: 'merge' | 'create' | 'cancel'; mergeWithClientId?: string; reason?: string }) => Promise<void>
}) {
  const [choice, setChoice] = useState<'merge' | 'create'>('merge')
  const [mergeTarget, setMergeTarget] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const hasMatch = !!(matches && (matches.clientByEmail || matches.clientByPhone))
  const target = mergeTarget ?? matches?.clientByEmail?.id ?? matches?.clientByPhone?.id ?? null

  useEffect(() => {
    if (open) {
      setChoice('merge')
      setReason('')
      setError(null)
    }
  }, [open])

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      if (hasMatch && choice === 'merge' && target) {
        await onConfirm({ mode: 'merge', mergeWithClientId: target })
      } else {
        await onConfirm({ mode: 'create', reason: reason.trim() || undefined })
      }
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={`Convertir ${reference}`}>
      <div data-hpp-merge-dialog className="space-y-4">
        <div className="rounded-xl bg-slate-50 p-3 text-sm">
          <p className="font-semibold text-slate-700">Recherche automatique</p>
          {matches ? (
            <ul className="mt-2 space-y-1 text-slate-600">
              <li>
                Email : {matches.clientByEmail ? (
                  <Link href={`/gestion/clients/${matches.clientByEmail.id}`} className="font-semibold text-[#0B5FFF] underline">
                    {matches.clientByEmail.name}
                  </Link>
                ) : 'aucun client'}
              </li>
              <li>
                Téléphone : {matches.clientByPhone ? (
                  <Link href={`/gestion/clients/${matches.clientByPhone.id}`} className="font-semibold text-[#0B5FFF] underline">
                    {matches.clientByPhone.name}
                  </Link>
                ) : 'aucun client'}
              </li>
              <li>Autres demandes en cours : {matches.otherRequests.length}</li>
            </ul>
          ) : (
            <p className="mt-1 text-slate-500">Analyse en cours…</p>
          )}
        </div>

        {hasMatch ? (
          <>
            <div className="space-y-2">
              <RadioRow checked={choice === 'merge'} onChange={() => setChoice('merge')} title="Fusionner avec le client existant (recommandé)" desc="La demande est rattachée à la fiche existante, une note est ajoutée à sa timeline." />
              <RadioRow checked={choice === 'create'} onChange={() => setChoice('create')} title="Créer un nouveau client quand même" desc="Raison textuelle obligatoire (doublon réel = 2 entités distinctes)." />
            </div>
            {choice === 'create' && (
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value.slice(0, 500))}
                rows={2}
                placeholder="Raison obligatoire (ex: homonymes, entités juridiques distinctes)"
                className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]"
              />
            )}
          </>
        ) : (
          <p className="rounded-xl bg-green-50 p-3 text-sm text-green-800">Aucun client existant — création directe.</p>
        )}

        {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <div className="flex gap-2 pb-2">
          <button type="button" onClick={() => onOpenChange(false)} className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold">Annuler</button>
          <button
            type="button"
            onClick={confirm}
            disabled={busy || (hasMatch && choice === 'create' && reason.trim().length < 3)}
            className="flex-[2] rounded-xl bg-[#0B5FFF] py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? 'Conversion…' : hasMatch && choice === 'merge' ? 'Fusionner' : 'Créer le client'}
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}

function RadioRow({ checked, onChange, title, desc }: { checked: boolean; onChange: () => void; title: string; desc: string }) {
  return (
    <button
      type="button"
      onClick={onChange}
      className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left ${checked ? 'border-[#0B5FFF] bg-blue-50/60' : 'border-slate-300 bg-white'}`}
    >
      <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${checked ? 'border-[#0B5FFF]' : 'border-slate-400'}`}>
        {checked && <span className="h-2 w-2 rounded-full bg-[#0B5FFF]" />}
      </span>
      <span>
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        <span className="block text-xs text-slate-600">{desc}</span>
      </span>
    </button>
  )
}
