'use client'

/**
 * MessageComposer (Phase 6.5, Gap 3) — composer de chat avec pièces jointes :
 * bouton 📎 → BottomSheet (Caméra / Galerie) → upload immédiat (multipart,
 * magic bytes + ClamAV côté serveur) → previews mini (nom + taille + ✕).
 * Envoi : POST reply { body, attachmentIds } — max 5 PJ, 25 Mo au total.
 */
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Paperclip, Camera, Image as ImageIcon, X } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { Button } from '@/components/ui/button'

export interface PendingAttachment {
  docId: string
  title: string
  mimeType: string
  sizeBytes: number
}

export const MAX_ATTACHMENTS = 5
export const MAX_TOTAL_BYTES = 25 * 1024 * 1024

interface Props {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  busy?: boolean
  disabled?: boolean
  attachments: PendingAttachment[]
  onAttachmentsChange: (a: PendingAttachment[]) => void
  offline?: boolean
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} o`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`
  return `${(n / 1024 / 1024).toFixed(1)} Mo`
}

export function MessageComposer({ value, onChange, onSend, busy, disabled, attachments, onAttachmentsChange, offline }: Props) {
  const [sheetOpen, setSheetOpen] = useState(false)
  const [uploading, setUploading] = useState(0) // nb uploads en cours
  const galleryRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)

  async function uploadFiles(files: FileList | null) {
    if (!files?.length) return
    setSheetOpen(false)
    for (const file of Array.from(files)) {
      if (attachments.length + uploading >= MAX_ATTACHMENTS) {
        toast.error(`Maximum ${MAX_ATTACHMENTS} pièces jointes par message`)
        break
      }
      const totalNow = attachments.reduce((acc, a) => acc + a.sizeBytes, 0) + file.size
      if (totalNow > MAX_TOTAL_BYTES) {
        toast.error('Taille totale > 25 Mo — retirez une pièce jointe')
        continue
      }
      setUploading((u) => u + 1)
      try {
        const form = new FormData()
        form.append('file', file)
        const res = await fetch('/api/portail/messages/attachments', { method: 'POST', body: form })
        const d = await res.json().catch(() => ({}))
        if (!res.ok) {
          toast.error(d.message === 'FILE_INFECTED' || d.error === 'FILE_INFECTED' ? 'Fichier rejeté (antivirus)' : 'Fichier rejeté (type ou taille invalide)')
          continue
        }
        onAttachmentsChange([...attachments, { docId: d.attachment.id, title: d.attachment.title ?? file.name, mimeType: d.attachment.mimeType, sizeBytes: d.attachment.sizeBytes }])
      } catch {
        toast.error('Upload impossible — vérifiez votre connexion')
      } finally {
        setUploading((u) => u - 1)
      }
    }
  }

  const canSend = !disabled && (value.trim().length > 0 || attachments.length > 0) && uploading === 0

  return (
    <div className="sticky bottom-24 space-y-2">
      {/* Previews des PJ en attente */}
      {(attachments.length > 0 || uploading > 0) && (
        <ul className="flex flex-wrap gap-2" aria-label="Pièces jointes en attente">
          {attachments.map((a) => (
            <li key={a.docId} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-sm">
              <span aria-hidden>{a.mimeType.startsWith('image/') ? '🖼️' : '📄'}</span>
              <span className="max-w-[140px] truncate font-medium text-slate-700">{a.title}</span>
              <span className="text-slate-400">{formatBytes(a.sizeBytes)}</span>
              <button
                type="button"
                aria-label={`Retirer ${a.title}`}
                onClick={() => onAttachmentsChange(attachments.filter((x) => x.docId !== a.docId))}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
          {uploading > 0 && (
            <li className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-500 shadow-sm">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Upload… ({uploading})
            </li>
          )}
        </ul>
      )}

      <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        {/* 📎 Joindre — BottomSheet Caméra / Galerie */}
        <input ref={galleryRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => void uploadFiles(e.target.files)} aria-hidden />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void uploadFiles(e.target.files)} aria-hidden />
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          disabled={disabled || attachments.length + uploading >= MAX_ATTACHMENTS}
          aria-label="Joindre une photo ou un document"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
        >
          <Paperclip className="h-5 w-5" aria-hidden />
        </button>

        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={2}
          maxLength={2000}
          placeholder={offline ? 'Hors ligne — votre message sera envoyé au retour du réseau…' : 'Écrire un message…'}
          aria-label="Écrire un message"
          className="flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm"
        />
        <Button type="button" onClick={onSend} disabled={busy || !canSend} className="rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]">
          {busy ? '…' : 'Envoyer'}
        </Button>
      </div>

      <BottomSheet open={sheetOpen} onOpenChange={setSheetOpen} title="Ajouter une pièce jointe">
        <div className="grid grid-cols-2 gap-3 pb-4">
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white p-6 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Camera className="h-6 w-6 text-[#0B5FFF]" aria-hidden />
            Caméra
          </button>
          <button
            type="button"
            onClick={() => galleryRef.current?.click()}
            className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white p-6 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ImageIcon className="h-6 w-6 text-[#0B5FFF]" aria-hidden />
            Galerie / Fichiers
          </button>
        </div>
      </BottomSheet>
    </div>
  )
}
