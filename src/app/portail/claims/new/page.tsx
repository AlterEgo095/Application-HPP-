'use client'

/** /portail/claims/new — création réclamation (type, sujet, description, colis lié). */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { enqueueMutation } from '@/lib/hpp-offline'
import { firePushSignal } from '@/components/ui/NotificationPermissionPrompt'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const TYPES = [
  { value: 'DAMAGE', label: 'Colis endommagé' },
  { value: 'DELAY', label: 'Retard de livraison' },
  { value: 'LOST', label: 'Colis perdu' },
  { value: 'WRONG_ITEM', label: 'Mauvais article' },
  { value: 'BILLING', label: 'Problème de facturation' },
  { value: 'OTHER', label: 'Autre' },
]

export default function NewClaimPage() {
  const router = useRouter()
  const [type, setType] = useState('DAMAGE')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [shipments, setShipments] = useState<{ id: string; number: string; destination: string }[] | null>(null)
  const [shipmentId, setShipmentId] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const t = setTimeout(
      () =>
        api<{ items: { id: string; number: string; destination: string }[] }>('/api/portail/shipments?limit=50')
          .then((d) => setShipments(d.items))
          .catch(() => setShipments([])),
      0,
    )
    return () => clearTimeout(t)
  }, [])

  const canSubmit = useMemo(
    () => subject.trim().length >= 3 && description.trim().length >= 10,
    [subject, description],
  )

  const submit = useCallback(async () => {
    setBusy(true)
    const payload = {
      subject: subject.trim(),
      description: description.trim(),
      type,
      shipmentId: shipmentId || undefined,
    }
    // Phase 6.5 D18 : 1re création de devis/claim = action utile → prompt push autorisé
    firePushSignal()
    // Phase 6.5 D19 : hors ligne (sans PJ) → mutation en file d'attente
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await enqueueMutation('claim-create', '/api/portail/claims', payload)
      toast.success('Réclamation enregistrée hors ligne', { description: 'Synchronisée automatiquement au retour du réseau.' })
      router.push('/portail/claims')
      setBusy(false)
      return
    }
    try {
      const d = await api<{ claim: { id: string; reference: string } }>('/api/portail/claims', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      toast.success(`Réclamation ${d.claim.reference} ouverte`)
      router.push(`/portail/claims/${d.claim.id}`)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }, [subject, description, type, shipmentId, router])

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Nouvelle réclamation</h1>

      <section className="space-y-2" aria-label="Type de problème">
        <Label>Type de problème</Label>
        <div className="grid grid-cols-2 gap-2">
          {TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              onClick={() => setType(t.value)}
              aria-pressed={type === t.value}
              className={`rounded-xl border px-3 py-2.5 text-sm font-medium ${
                type === t.value ? 'border-[#0B5FFF] bg-[#0B5FFF]/10 text-[#003087]' : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-1.5">
        <Label htmlFor="claim-subject">Sujet</Label>
        <Input
          id="claim-subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Ex : carton n°2 ouvert à réception"
          maxLength={120}
        />
      </section>

      <section className="space-y-1.5">
        <Label htmlFor="claim-description">Description détaillée</Label>
        <textarea
          id="claim-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={5}
          maxLength={2000}
          placeholder="Décrivez ce qui s'est passé (min. 10 caractères)…"
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
        />
        <p className="text-right text-xs text-slate-400">{description.length}/2000</p>
      </section>

      <section className="space-y-1.5">
        <Label htmlFor="claim-shipment">Colis concerné (optionnel)</Label>
        <select
          id="claim-shipment"
          value={shipmentId}
          onChange={(e) => setShipmentId(e.target.value)}
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
        >
          <option value="">Aucun colis spécifique</option>
          {(shipments ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.number} — {s.destination}
            </option>
          ))}
        </select>
      </section>

      <Button
        type="button"
        onClick={submit}
        disabled={!canSubmit || busy}
        className="w-full rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
      >
        {busy ? 'Envoi…' : 'Ouvrir la réclamation'}
      </Button>
    </div>
  )
}
