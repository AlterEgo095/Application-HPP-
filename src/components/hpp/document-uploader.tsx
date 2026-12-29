'use client'

/**
 * DocumentUploader (Phase 4) — BottomSheet d'upload : caméra (input capture)
 * ou galerie, preview, progress, analyse antivirus affichée, erreurs claires.
 * Le serveur valide par magic bytes + taille + ClamAV (le client ne décide rien).
 */
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Camera, ImageUp, FileWarning } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

const DOC_TYPES = [
  { value: 'BILL_OF_LADING', label: 'Connaissement (BL)' },
  { value: 'AWB', label: 'LTA aérien (AWB)' },
  { value: 'CUSTOMS', label: 'Document douane' },
  { value: 'RECEIPT', label: 'Reçu' },
  { value: 'PACKING_LIST', label: 'Liste de colisage' },
  { value: 'OTHER', label: 'Autre' },
]

const MAX_MB = { pdf: 10, image: 5 }

export function DocumentUploader({
  open,
  onOpenChange,
  clientId,
  shipmentId,
  onDone,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  clientId: string
  shipmentId?: string
  onDone: () => void
}) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [docType, setDocType] = useState('BILL_OF_LADING')
  const [isInternal, setIsInternal] = useState(false)
  const [busy, setBusy] = useState(false)

  function pick(f: File | undefined | null) {
    if (!f) return
    if (f.size > 11 * 1024 * 1024) {
      toast.error('Fichier trop volumineux (max 10 Mo)')
      return
    }
    setFile(f)
    setPreview(f.type.startsWith('image/') ? URL.createObjectURL(f) : null)
  }

  function reset() {
    setFile(null)
    setPreview(null)
    setDocType('BILL_OF_LADING')
    setIsInternal(false)
  }

  async function upload() {
    if (!file) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('clientId', clientId)
      fd.append('docType', docType)
      if (shipmentId) fd.append('shipmentId', shipmentId)
      if (isInternal) fd.append('isInternal', 'true')
      // fetch direct (multipart — pas via api() JSON)
      const res = await fetch('/api/gestion/documents', { method: 'POST', body: fd })
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string }
      if (!res.ok) {
        if (res.status === 400 && data.error === 'FILE_INFECTED') {
          toast.error('Fichier rejeté : analyse antivirus positive')
        } else if (res.status === 413) {
          toast.error(data.message ?? 'Fichier trop volumineux')
        } else if (res.status === 400 && data.error === 'INVALID_MIME') {
          toast.error(data.message ?? 'Type de fichier non autorisé')
        } else {
          toast.error(apiErrorMessage(data.error ?? `Erreur ${res.status}`))
        }
        return
      }
      toast.success('Document ajouté')
      onOpenChange(false)
      reset()
      onDone()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v)
        if (!v) reset()
      }}
      title="Ajouter un document"
    >
      <div className="space-y-4 pb-4">
        {!file ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white p-5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Camera className="h-6 w-6 text-[#0B5FFF]" aria-hidden />
                Caméra
              </button>
              <button
                type="button"
                onClick={() => galleryRef.current?.click()}
                className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white p-5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <ImageUp className="h-6 w-6 text-[#0B5FFF]" aria-hidden />
                Galerie
              </button>
            </div>
            {/* capture=camera sur mobile ; accept image+pdf */}
            <input
              ref={cameraRef}
              type="file"
              accept="image/*,.pdf"
              capture="environment"
              className="hidden"
              onChange={(e) => pick(e.target.files?.[0])}
              aria-label="Prendre une photo"
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => pick(e.target.files?.[0])}
              aria-label="Choisir un fichier"
            />
            <p className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <FileWarning className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              PDF jusqu&apos;à {MAX_MB.pdf} Mo, image jusqu&apos;à {MAX_MB.image} Mo. Analyse antivirus automatique à
              l&apos;envoi.
            </p>
          </>
        ) : (
          <>
            {preview ? (
              <img src={preview} alt="Aperçu du document" className="max-h-48 w-full rounded-xl object-contain" />
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-sm text-slate-700">
                {file.name} — {(file.size / 1024 / 1024).toFixed(2)} Mo
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="doc-type">Type de document</Label>
              <select
                id="doc-type"
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                {DOC_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            {shipmentId && (
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={isInternal}
                  onChange={(e) => setIsInternal(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Document interne (non visible par le client)
              </label>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={reset} disabled={busy} className="flex-1 rounded-xl">
                Changer
              </Button>
              <Button
                type="button"
                onClick={upload}
                disabled={busy}
                className="flex-1 rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
              >
                {busy ? 'Analyse en cours…' : 'Envoyer'}
              </Button>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
