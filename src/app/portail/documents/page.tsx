'use client'

/** /portail/documents — documents partagés par HPP : liste API + téléchargement audit (Phase 4). */
import { useCallback, useEffect, useState } from 'react'
import { FolderOpen, Download } from 'lucide-react'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { api, fmtDate } from '@/lib/hpp-client'
import { toast } from 'sonner'

interface PortalDoc {
  id: string
  docType: string
  title: string | null
  mimeType: string
  sizeBytes: number
  createdAt: string
  shipment: { number: string } | null
}

const TYPE_LABELS: Record<string, string> = {
  BILL_OF_LADING: 'Connaissement (BL)',
  AWB: 'LTA aérien (AWB)',
  CUSTOMS: 'Document douane',
  RECEIPT: 'Reçu',
  PACKING_LIST: 'Liste de colisage',
  QUOTE_PDF: 'Devis PDF',
  INVOICE_PDF: 'Facture PDF',
  OTHER: 'Autre',
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`
}

export default function PortailDocuments() {
  const [items, setItems] = useState<PortalDoc[] | null>(null)

  const load = useCallback(() => {
    api<{ items: PortalDoc[] }>('/api/portail/documents?limit=50')
      .then((d) => setItems(d.items))
      .catch(() => setItems([]))
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Documents</h1>
      {items === null ? (
        <SkeletonList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="Aucun document partagé"
          description="Factures, reçus, connaissements et documents de transport partagés par HPP apparaîtront ici."
        />
      ) : (
        <ul className="space-y-2">
          {items.map((d) => (
            <li key={d.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-hpp-doc-type={d.docType}>
              <a
                href={`/api/portail/documents/${d.id}/download`}
                target="_blank"
                rel="noopener"
                className="flex items-center gap-3"
                onClick={() => toast.info('Ouverture du document…')}
                aria-label={`Ouvrir ${d.title ?? TYPE_LABELS[d.docType] ?? 'document'}`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0B5FFF]/10 text-[#003087]">
                  <Download className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">
                    {d.title ?? TYPE_LABELS[d.docType] ?? 'Document'}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {TYPE_LABELS[d.docType] ?? d.docType} · {fmtSize(d.sizeBytes)} · {fmtDate(d.createdAt)}
                    {d.shipment ? ` · ${d.shipment.number}` : ''}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">
        Les documents sont servis par une API sécurisée (vérification de propriétaire + journal d&apos;accès) — jamais en accès direct.
      </p>
    </div>
  )
}
