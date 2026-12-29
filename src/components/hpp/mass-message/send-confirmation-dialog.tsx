'use client'

/** Phase 8C — confirmation finale avant envoi (lecture requise du count exact). */
import { useState } from 'react'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { TriangleAlert } from 'lucide-react'

export function SendConfirmationDialog({
  open,
  count,
  onConfirm,
  onCancel,
  busy,
}: {
  open: boolean
  count: number
  onConfirm: () => void
  onCancel: () => void
  busy: boolean
}) {
  const [typed, setTyped] = useState('')
  const ready = typed.trim() === String(count)
  return (
    <AlertDialog open={open} onOpenChange={(v) => { if (!v) onCancel() }}>
      <AlertDialogContent data-testid="mm-confirm-dialog" className="max-w-sm">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <TriangleAlert className="h-4 w-4 text-amber-500" aria-hidden />
            Confirmer l'envoi groupé
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-left">
              <p>
                Le message sera envoyé à <strong data-testid="mm-confirm-count">{count}</strong> destinataire(s). Cette action est
                enregistrée dans l'audit et ne peut pas être annulée.
              </p>
              <label htmlFor="mm-confirm-type" className="block text-xs font-semibold text-slate-700">
                Tapez {count} pour confirmer :
              </label>
              <input
                id="mm-confirm-type"
                data-testid="mm-confirm-type"
                inputMode="numeric"
                value={typed}
                onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#0B5FFF]"
                placeholder={String(count)}
              />
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <button
            type="button"
            onClick={onCancel}
            data-testid="mm-confirm-cancel"
            className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!ready || busy}
            data-testid="mm-confirm-send"
            className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? 'Envoi…' : `Envoyer à ${count}`}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
