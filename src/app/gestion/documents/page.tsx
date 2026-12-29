'use client'

/** /gestion/documents — bibliothèque documents : filtres, upload, archive (Phase 4). */
import { useCallback, useEffect, useState } from 'react'
import { FolderOpen, Plus } from 'lucide-react'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { DocumentRow, type DocumentItem } from '@/components/hpp/document-row'
import { DocumentUploader } from '@/components/hpp/document-uploader'
import { EmptyState, SkeletonList } from '@/components/hpp/empty-state'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

interface DocRow extends DocumentItem {
  client: { id: string; name: string }
}

const TYPE_FILTERS = [
  { value: 'ALL', label: 'Tous' },
  { value: 'BILL_OF_LADING', label: 'BL' },
  { value: 'AWB', label: 'AWB' },
  { value: 'CUSTOMS', label: 'Douane' },
  { value: 'RECEIPT', label: 'Reçus' },
  { value: 'PACKING_LIST', label: 'Colisage' },
  { value: 'OTHER', label: 'Autres' },
]

export default function GestionDocuments() {
  const [items, setItems] = useState<DocRow[] | null>(null)
  const [docType, setDocType] = useState('ALL')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [uploadOpen, setUploadOpen] = useState(false)
  const limit = 20

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit), docType })
    try {
      const d = await api<{ items: DocRow[]; total: number }>(`/api/gestion/documents?${params}`)
      setItems(d.items)
      setTotal(d.total)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      setItems([])
    }
  }, [page, docType])

  useEffect(() => {
    // setTimeout(0) : évite le setState synchronisé dans l'effet (react-hooks/set-state-in-effect)
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  async function archive(docId: string) {
    try {
      await api(`/api/gestion/documents/${docId}`, { method: 'DELETE' })
      toast.success('Document archivé')
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    }
  }

  const pages = Math.ceil(total / limit)
  // clientId pour l'uploader : choisi via la fiche client en pratique — ici on
  // exige de sélectionner depuis la fiche colis/client ; bouton désactivé si aucun client.
  const [firstClientId, setFirstClientId] = useState<string | null>(null)
  useEffect(() => {
    api<{ items: { id: string; name: string }[] }>('/api/gestion/clients?limit=1')
      .then((d) => setFirstClientId(d.items[0]?.id ?? null))
      .catch(() => setFirstClientId(null))
  }, [])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">Documents</h1>
        <Button
          type="button"
          size="sm"
          onClick={() => setUploadOpen(true)}
          disabled={!firstClientId}
          className="rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
          aria-label="Ajouter un document"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> Ajouter
        </Button>
      </div>

      {!firstClientId && (
        <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
          Créez d&apos;abord un client pour uploader un document (le fichier est rangé dans son espace).
        </p>
      )}

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Filtre par type">
        {TYPE_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            role="tab"
            aria-selected={docType === f.value}
            onClick={() => {
              setDocType(f.value)
              setPage(1)
            }}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${
              docType === f.value ? 'bg-[#0B5FFF] text-white' : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {items === null ? (
        <SkeletonList rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="Aucun document"
          description="BL, AWB, documents douane et reçus partagés aux clients apparaîtront ici."
        />
      ) : (
        <ul className="space-y-2">
          {items.map((d) => (
            <DocumentRow key={d.id} doc={d} canManage downloadUrl={`/api/gestion/documents/${d.id}/download`} onDelete={archive} />
          ))}
        </ul>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Précédent
          </Button>
          <span className="text-xs text-slate-500">
            Page {page} / {pages} — {total} documents
          </span>
          <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Suivant
          </Button>
        </div>
      )}

      {firstClientId && (
        <DocumentUploader open={uploadOpen} onOpenChange={setUploadOpen} clientId={firstClientId} onDone={load} />
      )}
    </div>
  )
}
