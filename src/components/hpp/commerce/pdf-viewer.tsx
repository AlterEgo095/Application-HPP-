'use client'

/**
 * PdfViewer (Phase 3, décision D-P3-7) — visualisation PDF plein écran via
 * iframe natif (PAS de react-pdf). Bouton fermer + bouton « Télécharger »
 * (ancre download). Lazy : l'iframe n'est rendue que si open=true.
 */
import { Download, X } from 'lucide-react'

export function PdfViewer({
  open = true,
  url,
  title,
  onClose,
}: {
  open?: boolean
  url: string
  title?: string
  onClose?: () => void
}) {
  if (!open || !url) return null
  const label = title ?? 'Document PDF'
  return (
    <div data-hpp-pdf-viewer className="fixed inset-0 z-50 flex flex-col bg-slate-900">
      <header
        className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 8px)' }}
      >
        <p className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">{label}</p>
        <a
          href={url}
          download
          target="_blank"
          rel="noreferrer"
          data-hpp-pdf-download
          className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-[#0B5FFF] px-3 text-xs font-bold text-white active:scale-[0.97]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden /> Télécharger
        </a>
        {onClose && (
          <button
            type="button"
            aria-label="Fermer"
            onClick={onClose}
            className="shrink-0 rounded-full p-2 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </header>
      <iframe src={url} title={label} className="h-full w-full flex-1 bg-white" />
    </div>
  )
}
