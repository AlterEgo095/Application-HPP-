'use client'

/**
 * ShipmentTransitionSheet (Phase 4) — BottomSheet transition de statut :
 * choix du statut cible (machine à états), note, lieu, visibilité portail.
 */
import { useState } from 'react'
import { toast } from 'sonner'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { enqueueMutation } from '@/lib/hpp-offline'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const TRANSITION_OPTIONS = [
  { to: 'IN_TRANSIT', label: 'En transit', from: ['COLLECTED', 'CUSTOMS'] },
  { to: 'CUSTOMS', label: 'En douane', from: ['IN_TRANSIT'] },
  { to: 'DELIVERED', label: 'Livré', from: ['IN_TRANSIT', 'CUSTOMS'] },
  { to: 'CANCELLED', label: 'Annuler', from: ['COLLECTED', 'IN_TRANSIT'] },
] as const

export function ShipmentTransitionSheet({
  open,
  onOpenChange,
  shipmentId,
  currentStatus,
  onDone,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  shipmentId: string
  currentStatus: string
  onDone: () => void
}) {
  const [to, setTo] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [location, setLocation] = useState('')
  const [isPublic, setIsPublic] = useState(true)
  const [busy, setBusy] = useState(false)

  const options = TRANSITION_OPTIONS.filter((o) => o.from.includes(currentStatus as never))

  async function submit() {
    if (!to) return
    setBusy(true)
    const payload = {
      to,
      note: note.trim() || undefined,
      location: location.trim() || undefined,
      isPublic,
    }
    // Phase 6.5 D19 : hors ligne → mutation en file d'attente (replay auto au retour réseau)
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await enqueueMutation('shipment-transition', `/api/gestion/shipments/${shipmentId}/transition`, payload)
      toast('Action enregistrée hors ligne', { description: 'La transition sera appliquée au retour du réseau.' })
      onOpenChange(false)
      setTo(null)
      setNote('')
      setBusy(false)
      return
    }
    try {
      await api(`/api/gestion/shipments/${shipmentId}/transition`, {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      toast.success('Expédition mise à jour')
      onOpenChange(false)
      setTo(null)
      setNote('')
      setLocation('')
      onDone()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Changer le statut">
      <div className="space-y-4 pb-4">
        <div className="grid grid-cols-2 gap-2">
          {options.map((o) => (
            <button
              key={o.to}
              type="button"
              onClick={() => setTo(o.to)}
              aria-pressed={to === o.to}
              className={`rounded-xl border px-3 py-3 text-sm font-medium transition-colors ${
                to === o.to
                  ? 'border-[#0B5FFF] bg-[#0B5FFF]/10 text-[#003087]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>

        {to === 'CANCELLED' && (
          <div className="space-y-1.5">
            <Label htmlFor="cancel-reason">Raison de l&apos;annulation (obligatoire)</Label>
            <Input
              id="cancel-reason"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex : client a annulé la commande"
              maxLength={500}
            />
          </div>
        )}

        {to && to !== 'CANCELLED' && (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="tr-note">Note (optionnelle)</Label>
              <Input
                id="tr-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex : embarquement confirmé"
                maxLength={500}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tr-location">Lieu actuel (optionnel)</Label>
              <Input
                id="tr-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ex : Dubaï, hub JAFZA"
                maxLength={80}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Visible par le client sur son portail
            </label>
          </>
        )}

        <Button
          type="button"
          onClick={submit}
          disabled={!to || busy || (to === 'CANCELLED' && note.trim().length < 5)}
          className="w-full rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
        >
          {busy ? 'Enregistrement…' : 'Confirmer la transition'}
        </Button>
      </div>
    </BottomSheet>
  )
}
