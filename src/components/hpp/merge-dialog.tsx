'use client'

/** MergeDialog (Phase 2 §3.9) — fusion 3 étapes : recherche → comparaison → confirmation FUSIONNER. */
import { useState } from 'react'
import { Search } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { api } from '@/lib/hpp-client'

export interface MergePreview {
  client: { id: string; name: string; email?: string | null; phone?: string | null; nif?: string | null; rccm?: string | null }
  counts: Record<string, number>
}

export function MergeDialog({
  open,
  onOpenChange,
  currentClient,
  onMerged,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  currentClient: { id: string; name: string; email?: string | null; phone?: string | null; nif?: string | null; rccm?: string | null }
  onMerged: (primaryId: string) => void
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<{ id: string; name: string; email?: string | null }[]>([])
  const [secondary, setSecondary] = useState<MergePreview | null>(null)
  const [primaryChoice, setPrimaryChoice] = useState<'current' | 'other'>('current')
  const [reason, setReason] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function searchClients() {
    if (search.trim().length < 2) return
    setBusy(true)
    try {
      const d = await api<{ items: { id: string; name: string; email?: string | null }[] }>(
        `/api/gestion/clients?search=${encodeURIComponent(search.trim())}&limit=10`,
      )
      setResults(d.items.filter((c) => c.id !== currentClient.id))
    } finally {
      setBusy(false)
    }
  }

  async function pickSecondary(id: string) {
    setBusy(true)
    try {
      const d = await api<MergePreview>(`/api/gestion/clients/${id}/merge`)
      setSecondary(d)
      setStep(2)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur')
    } finally {
      setBusy(false)
    }
  }

  async function executeMerge() {
    if (!secondary) return
    setBusy(true)
    setError(null)
    try {
      const res = await api<{ primaryClientId: string }>(`/api/gestion/clients/${currentClient.id}/merge`, {
        method: 'POST',
        body: JSON.stringify({ secondaryClientId: secondary.client.id, primaryChoice, reason: reason.trim() }),
      })
      onMerged(res.primaryClientId)
      onOpenChange(false)
      setStep(1)
      setSecondary(null)
      setConfirmText('')
      setReason('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur de fusion')
    } finally {
      setBusy(false)
    }
  }

  const primary = primaryChoice === 'current' ? currentClient : secondary?.client
  const absorbee = primaryChoice === 'current' ? secondary?.client : currentClient

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Fusionner ce client">
      <div data-hpp-merge-dialog className="space-y-4">
        {step === 1 && (
          <>
            <p className="text-sm text-slate-600">Rechercher le client à absorber dans {currentClient.name} :</p>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && searchClients()}
                  placeholder="Email, téléphone ou nom"
                  className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
                />
              </div>
              <button type="button" onClick={searchClients} disabled={busy} className="rounded-xl bg-[#0B5FFF] px-4 text-sm font-bold text-white disabled:opacity-50">
                OK
              </button>
            </div>
            <ul className="space-y-1.5">
              {results.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => pickSecondary(r.id)} className="w-full rounded-xl border border-slate-200 p-3 text-left hover:bg-slate-50">
                    <p className="text-sm font-semibold text-slate-900">{r.name}</p>
                    <p className="text-xs text-slate-500">{r.email ?? ''}</p>
                  </button>
                </li>
              ))}
              {results.length === 0 && search.trim().length >= 2 && !busy && <li className="text-sm text-slate-500">Aucun résultat</li>}
            </ul>
          </>
        )}

        {step === 2 && secondary && (
          <>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Étape 2/3 — Comparaison</p>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-[10px] font-bold uppercase text-slate-500">Fiche consultée</p>
                <p className="font-semibold text-slate-900">{currentClient.name}</p>
                <p className="text-xs text-slate-500">{currentClient.email ?? '—'}</p>
                <p className="text-xs text-slate-500">NIF : {currentClient.nif ?? '—'}</p>
                <p className="text-xs text-slate-500">RCCM : {currentClient.rccm ?? '—'}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-[10px] font-bold uppercase text-slate-500">À absorber</p>
                <p className="font-semibold text-slate-900">{secondary.client.name}</p>
                <p className="text-xs text-slate-500">{secondary.client.email ?? '—'}</p>
                <p className="text-xs text-slate-500">NIF : {secondary.client.nif ?? '—'}</p>
                <p className="text-xs text-slate-500">RCCM : {secondary.client.rccm ?? '—'}</p>
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              Entités du secondaire : {Object.entries(secondary.counts).map(([k, v]) => `${v} ${k}`).filter((s) => !s.startsWith('0 ')).join(', ') || 'aucune'}
            </div>
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Client à conserver</p>
              <RadioRow checked={primaryChoice === 'current'} onChange={() => setPrimaryChoice('current')} title={`${currentClient.name} (fiche consultée)`} desc="Le secondaire est absorbé dans la fiche actuelle." />
              <RadioRow checked={primaryChoice === 'other'} onChange={() => setPrimaryChoice('other')} title={`${secondary.client.name}`} desc="La fiche actuelle est absorbée dans le secondaire." />
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(1)} className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold">Retour</button>
              <button type="button" onClick={() => setStep(3)} className="flex-[2] rounded-xl bg-[#0B5FFF] py-2.5 text-sm font-bold text-white">Continuer</button>
            </div>
          </>
        )}

        {step === 3 && secondary && absorbee && (
          <>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Étape 3/3 — Confirmation</p>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, 500))}
              rows={3}
              placeholder="Raison de la fusion (min 10 caractères)"
              className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]"
            />
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <p className="font-bold">Cette action est irréversible.</p>
              <p className="mt-1">
                Toutes les entités de <strong>{absorbee.name}</strong> seront rattachées à <strong>{primary?.name}</strong>.
                La fiche absorbée sera archivée.
              </p>
            </div>
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="Taper FUSIONNER pour activer"
              data-hpp-merge-confirm-input
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono outline-none focus:border-red-500"
            />
            {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
            <div className="flex gap-2 pb-2">
              <button type="button" onClick={() => setStep(2)} className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold">Retour</button>
              <button
                type="button"
                onClick={executeMerge}
                disabled={confirmText !== 'FUSIONNER' || reason.trim().length < 10 || busy}
                className="flex-[2] rounded-xl bg-red-600 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {busy ? 'Fusion…' : 'Fusionner définitivement'}
              </button>
            </div>
          </>
        )}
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
