'use client'

/**
 * QuoteRefuseDialog (Phase 3) — BottomSheet refus de devis avec raison
 * obligatoire (textarea, min 3 caractères, validation inline).
 */
import { useState } from 'react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'

export function QuoteRefuseDialog({
  open,
  onOpenChange,
  quoteRef,
  onConfirm,
  loading = false,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  quoteRef?: string
  onConfirm: (reason: string) => Promise<void> | void
  loading?: boolean
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const busy = loading || submitting

  async function submit() {
    const trimmed = reason.trim()
    if (trimmed.length < 3) {
      setError('Raison obligatoire (3 caractères minimum).')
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
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Refuser le devis">
      <div className="space-y-3 pb-2">
        {quoteRef && (
          <p className="text-sm text-slate-600">
            Devis <span className="font-mono font-bold text-[#0B5FFF]">{quoteRef}</span>
          </p>
        )}
        <label className="block">
          <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Raison du refus (obligatoire)</span>
          <textarea
            value={reason}
            onChange={(e) => {
              setReason(e.target.value.slice(0, 500))
              if (error) setError('')
            }}
            rows={3}
            placeholder="Ex. : budget non validé, montant trop élevé…"
            data-hpp-refuse-reason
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
            Annuler
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy}
            data-hpp-refuse-confirm
            className="min-h-[44px] flex-[2] rounded-xl bg-red-600 py-2.5 text-sm font-bold text-white active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? 'Enregistrement…' : 'Refuser le devis'}
          </button>
        </div>
      </div>
    </BottomSheet>
  )
}
