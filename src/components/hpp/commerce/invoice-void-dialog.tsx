'use client'

/**
 * InvoiceVoidDialog (Phase 3) — BottomSheet annulation de facture : raison
 * obligatoire (min 10 caractères, compteur) + avertissement « le numéro reste
 * consommé, jamais réutilisé ». Bouton rouge (data-hpp-invoice-void-confirm).
 */
import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'

export function InvoiceVoidDialog({
  open,
  onOpenChange,
  invoiceRef,
  onConfirm,
  loading = false,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  invoiceRef?: string
  onConfirm: (reason: string) => Promise<void> | void
  loading?: boolean
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const busy = loading || submitting
  const MIN = 10

  async function submit() {
    const trimmed = reason.trim()
    if (trimmed.length < MIN) {
      setError(`Raison obligatoire (10 caractères minimum).`)
      return
    }
    setError('')
    setSubmitting(true)
    try {
      await onConfirm(trimmed)
      onOpenChange(false)
      setReason('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Annuler la facture">
      <div className="space-y-3 pb-2">
        {invoiceRef && (
          <p className="text-sm text-slate-600">
            Facture <span className="font-mono font-bold text-[#0B5FFF]">{invoiceRef}</span>
          </p>
        )}
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="flex items-start gap-2 text-sm font-semibold text-amber-900">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>Le numéro reste consommé, jamais réutilisé — la séquence FAC-* ne « revient » pas.</span>
          </p>
        </div>
        <label className="block">
          <span className="mb-1.5 flex items-center justify-between text-xs font-bold uppercase tracking-wide text-slate-500">
            <span>Raison d'annulation (obligatoire)</span>
            <span className={reason.trim().length >= MIN ? 'text-green-700' : 'text-slate-400'} data-hpp-void-reason-count>
              {reason.trim().length}/{MIN} min
            </span>
          </span>
          <textarea
            value={reason}
            onChange={(e) => {
              setReason(e.target.value.slice(0, 500))
              if (error) setError('')
            }}
            rows={3}
            placeholder="Ex. : erreur de saisie client, doublon avec FAC-2025-…"
            data-hpp-void-reason
            aria-invalid={error ? true : undefined}
            className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]"
          />
        </label>
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="min-h-[44px] flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            Retour
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy}
            data-hpp-invoice-void-confirm
            className="min-h-[44px] flex-[2] rounded-xl bg-red-600 py-2.5 text-sm font-bold text-white active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? 'Annulation…' : 'Annuler la facture'}
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
