'use client'

/** /gestion/scan — scanner caméra (getUserMedia + BarcodeDetector/jsQR) + saisie manuelle. */
import { useCallback, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { ScanLine, Search } from 'lucide-react'
import { toast } from 'sonner'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { CameraScanner } from '@/components/hpp/camera-scanner'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface ScanResult {
  shipment: { id: string; number: string; status: string; origin: string; destination: string }
  url: string
}

export default function GestionScan() {
  const router = useRouter()
  const [tracking, setTracking] = useState('')
  const [scanning, setScanning] = useState(false)
  const [busy, setBusy] = useState(false)

  /** Résout le code scanné/saisi puis ouvre la fiche — cible < 1 s. */
  const resolveAndOpen = useCallback(
    async (code: string) => {
      setBusy(true)
      try {
        const r = await api<ScanResult>(`/api/gestion/scan/${encodeURIComponent(code.trim())}`)
        toast.success(`${r.shipment.number} — ${r.shipment.origin} → ${r.shipment.destination}`)
        router.push(r.url)
      } catch (e) {
        toast.error(apiErrorMessage((e as Error).message))
      } finally {
        setBusy(false)
      }
    },
    [router],
  )

  function lookup(e: FormEvent) {
    e.preventDefault()
    if (tracking.trim()) void resolveAndOpen(tracking)
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Scanner</h1>
      <button
        type="button"
        onClick={() => setScanning(true)}
        className="w-full rounded-2xl border border-dashed border-[#0B5FFF]/50 bg-[#0B5FFF]/5 p-8 text-center transition-colors hover:bg-[#0B5FFF]/10"
        aria-label="Ouvrir la caméra pour scanner un QR"
      >
        <ScanLine className="mx-auto h-10 w-10 text-[#0B5FFF]" aria-hidden />
        <p className="mt-3 text-sm font-medium text-slate-700">Scanner l&apos;étiquette QR d&apos;un colis</p>
        <p className="mt-1 text-xs text-slate-500">Caméra activée au toucher — fiche ouverte en moins d&apos;une seconde</p>
      </button>

      <form onSubmit={lookup} className="flex gap-2">
        <Input
          value={tracking}
          onChange={(e) => setTracking(e.target.value)}
          placeholder="Code tracking (TRK-… ou EXP-…)"
          aria-label="Code tracking"
        />
        <Button type="submit" disabled={busy} className="rounded-xl bg-[#0B5FFF] hover:bg-[#0052E0]" aria-label="Rechercher">
          <Search className="h-4 w-4" aria-hidden />
        </Button>
      </form>

      {scanning && (
        <CameraScanner
          onDetect={(ref) => {
            setScanning(false)
            void resolveAndOpen(ref)
          }}
          onClose={() => setScanning(false)}
        />
      )}
    </div>
  )
}
