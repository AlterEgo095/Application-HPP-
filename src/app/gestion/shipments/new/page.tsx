'use client'

/** /gestion/shipments/new — wizard création (client → trajet → transporteur → récap). */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface ClientOption {
  id: string
  name: string
}

const MODES = [
  { value: 'AIR', label: 'Aérien' },
  { value: 'SEA', label: 'Maritime' },
  { value: 'ROAD', label: 'Route' },
  { value: 'EXPRESS', label: 'Express' },
]

export default function NewShipmentPage() {
  const router = useRouter()
  const [step, setStep] = useState(1)
  const [clients, setClients] = useState<ClientOption[] | null>(null)
  const [clientId, setClientId] = useState('')
  const [search, setSearch] = useState('')
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [mode, setMode] = useState('AIR')
  const [carrier, setCarrier] = useState('')
  const [weight, setWeight] = useState('')
  const [dimensions, setDimensions] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ items: ClientOption[] }>('/api/gestion/clients?limit=50')
      .then((d) => setClients(d.items))
      .catch(() => setClients([]))
  }, [])

  const filtered = useMemo(() => {
    if (!clients) return []
    const s = search.trim().toLowerCase()
    return s ? clients.filter((c) => c.name.toLowerCase().includes(s)) : clients
  }, [clients, search])

  const canNext = useMemo(() => {
    if (step === 1) return !!clientId
    return origin.trim().length > 0 && destination.trim().length > 0
  }, [step, clientId, origin, destination])

  const submit = useCallback(async () => {
    setBusy(true)
    try {
      const d = await api<{ shipment: { id: string; number: string } }>('/api/gestion/shipments', {
        method: 'POST',
        body: JSON.stringify({
          clientId,
          origin: origin.trim(),
          destination: destination.trim(),
          mode,
          carrier: carrier.trim() || undefined,
          weight: weight ? Number(weight) : undefined,
          dimensions: dimensions.trim() || undefined,
          description: description.trim() || undefined,
        }),
      })
      toast.success(`Expédition ${d.shipment.number} créée`)
      router.push(`/gestion/shipments/${d.shipment.id}`)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }, [clientId, origin, destination, mode, carrier, weight, dimensions, description, router])

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold text-slate-900">Nouvelle expédition</h1>

      {/* Progression wizard */}
      <ol className="flex items-center gap-2" aria-label="Étapes">
        {['Client', 'Trajet', 'Transport'].map((label, i) => (
          <li key={label} className="flex flex-1 items-center gap-2">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                step > i + 1 ? 'bg-[#30A46C] text-white' : step === i + 1 ? 'bg-[#0B5FFF] text-white' : 'bg-slate-200 text-slate-500'
              }`}
            >
              {i + 1}
            </span>
            <span className="text-xs text-slate-600">{label}</span>
            {i < 2 && <span className="h-0.5 flex-1 bg-slate-200" aria-hidden />}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <section className="space-y-3" aria-label="Choix du client">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un client…" aria-label="Recherche client" />
          {clients === null ? (
            <p className="text-sm text-slate-500">Chargement…</p>
          ) : (
            <ul className="max-h-80 space-y-2 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2">
              {filtered.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setClientId(c.id)
                      setStep(2)
                    }}
                    className={`w-full rounded-xl px-3 py-3 text-left text-sm font-medium hover:bg-slate-50 ${
                      clientId === c.id ? 'bg-[#0B5FFF]/10 text-[#003087]' : 'text-slate-700'
                    }`}
                  >
                    {c.name}
                  </button>
                </li>
              ))}
              {filtered.length === 0 && <li className="p-3 text-sm text-slate-500">Aucun client trouvé.</li>}
            </ul>
          )}
        </section>
      )}

      {step === 2 && (
        <section className="space-y-4" aria-label="Origine et destination">
          <div className="space-y-1.5">
            <Label htmlFor="origin">Origine</Label>
            <Input id="origin" value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="Ex : Kinshasa, RDC" maxLength={80} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="destination">Destination</Label>
            <Input id="destination" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Ex : Dubaï, UAE" maxLength={80} />
          </div>
          <div className="space-y-1.5">
            <Label>Mode de transport</Label>
            <div className="grid grid-cols-2 gap-2">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setMode(m.value)}
                  aria-pressed={mode === m.value}
                  className={`rounded-xl border px-3 py-2.5 text-sm font-medium ${
                    mode === m.value ? 'border-[#0B5FFF] bg-[#0B5FFF]/10 text-[#003087]' : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setStep(1)} className="flex-1 rounded-xl">
              Retour
            </Button>
            <Button type="button" disabled={!canNext} onClick={() => setStep(3)} className="flex-1 rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]">
              Continuer
            </Button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="space-y-4" aria-label="Transporteur et colis">
          <div className="space-y-1.5">
            <Label htmlFor="carrier">Transporteur (optionnel)</Label>
            <Input id="carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="Ex : DHL, CMA CGM" maxLength={80} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="weight">Poids (kg)</Label>
              <Input id="weight" type="number" min="0" step="0.1" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="12.5" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dimensions">Dimensions (LxlxH)</Label>
              <Input id="dimensions" value={dimensions} onChange={(e) => setDimensions(e.target.value)} placeholder="60x40x40" maxLength={40} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="description">Contenu (optionnel)</Label>
            <Input id="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex : matériel médical, 2 cartons" maxLength={500} />
          </div>
          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <p>
              <span className="font-medium">Récap :</span> {origin} → {destination} ({mode}) · {clients?.find((c) => c.id === clientId)?.name}
            </p>
            <p className="mt-1">Un numéro EXP-2026-NNNN et un code tracking seront générés automatiquement.</p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setStep(2)} disabled={busy} className="flex-1 rounded-xl">
              Retour
            </Button>
            <Button
              type="button"
              onClick={submit}
              disabled={busy}
              className="flex-1 rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
            >
              {busy ? 'Création…' : 'Créer l’expédition'}
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}
