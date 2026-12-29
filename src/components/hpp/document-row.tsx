'use client'

/** DocumentRow (Phase 4) — ligne document : badge type, titre, taille, date, actions. */
import { Download, Trash2, FileText } from 'lucide-react'
import { fmtDate } from '@/lib/hpp-client'

export interface DocumentItem {
  id: string
  docType: string
  title: string | null
  mimeType: string
  sizeBytes: number
  createdAt: string
  isInternal?: boolean
  shipment?: { number: string } | null
  client?: { name: string } | null
}

const TYPE_LABELS: Record<string, string> = {
  BILL_OF_LADING: 'BL',
  AWB: 'AWB',
  CUSTOMS: 'Douane',
  RECEIPT: 'Reçu',
  PACKING_LIST: 'Colisage',
  QUOTE_PDF: 'Devis',
  INVOICE_PDF: 'Facture',
  OTHER: 'Autre',
}

const TYPE_STYLES: Record<string, string> = {
  BILL_OF_LADING: 'bg-[#0B5FFF]/10 text-[#003087]',
  AWB: 'bg-teal-100 text-teal-800',
  CUSTOMS: 'bg-amber-100 text-amber-800',
  RECEIPT: 'bg-green-100 text-green-800',
  PACKING_LIST: 'bg-violet-100 text-violet-800',
  QUOTE_PDF: 'bg-slate-100 text-slate-700',
  INVOICE_PDF: 'bg-blue-50 text-[#003087]',
  OTHER: 'bg-slate-100 text-slate-600',
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`
}

export function DocumentRow({
  doc,
  canManage = false,
  downloadUrl,
  onDelete,
}: {
  doc: DocumentItem
  canManage?: boolean
  downloadUrl: string
  onDelete?: (id: string) => void
}) {
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-hpp-doc-type={doc.docType}>
      <a
        href={downloadUrl}
        className="flex min-w-0 flex-1 items-center gap-3"
        aria-label={`Télécharger ${doc.title ?? TYPE_LABELS[doc.docType] ?? 'document'}`}
      >
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TYPE_STYLES[doc.docType] ?? 'bg-slate-100 text-slate-600'}`}
          aria-hidden
        >
          <FileText className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-900">
            {doc.title ?? TYPE_LABELS[doc.docType] ?? doc.docType}
          </span>
          <span className="block text-xs text-slate-500">
            {TYPE_LABELS[doc.docType] ?? doc.docType} · {fmtSize(doc.sizeBytes)} · {fmtDate(doc.createdAt)}
            {doc.shipment ? ` · ${doc.shipment.number}` : ''}
            {doc.client ? ` · ${doc.client.name}` : ''}
            {doc.isInternal ? ' · interne' : ''}
          </span>
        </span>
        <Download className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
      </a>
      {canManage && onDelete && (
        <button
          type="button"
          onClick={() => onDelete(doc.id)}
          className="rounded-lg p-2 text-red-500 hover:bg-red-50"
          aria-label="Archiver le document"
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      )}
    </li>
  )
}
