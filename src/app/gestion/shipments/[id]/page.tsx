'use client'

/** /gestion/shipments/[id] — détail : timeline, transitions, events internes, documents (Phase 4). */
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight, Plus } from 'lucide-react'
import { AppHeader } from '@/components/hpp/app-header'
import { StatusPill } from '@/components/hpp/status-pill'
import { ShipmentTimeline, type TimelineEvent } from '@/components/hpp/shipment-timeline'
import { ShipmentTransitionSheet } from '@/components/hpp/shipment-transition-sheet'
import { DocumentUploader } from '@/components/hpp/document-uploader'
import { DocumentRow, type DocumentItem } from '@/components/hpp/document-row'
import { SkeletonList } from '@/components/hpp/empty-state'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtDate } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'

interface ShipmentDetail {
  id: string
  number: string
  trackingId: string
  trackingNumber: string | null
  origin: string
  destination: string
  mode: string
  status: string
  carrier: string | null
  weight: number | null
  dimensions: string | null
  description: string | null
  notes: string | null
  cancelReason: string | null
  createdAt: string
  client: { id: string; name: string; email?: string | null; phone?: string | null }
  events: TimelineEvent[]
  documents: DocumentItem[]
  order: { id: string; number: string } | null
}

export default function ShipmentDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [s, setS] = useState<ShipmentDetail | null>(null)
  const [transitionOpen, setTransitionOpen] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ shipment: ShipmentDetail }>(`/api/gestion/shipments/${id}`)
      setS(r.shipment)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    }
  }, [id])

  useEffect(() => {
    // setTimeout(0) : évite le setState synchronisé dans l'effet (react-hooks/set-state-in-effect)
    const t = setTimeout(() => void load(), 0)
    return () => clearTimeout(t)
  }, [load])

  async function archiveDoc(docId: string) {
    try {
      await api(`/api/gestion/documents/${docId}`, { method: 'DELETE' })
      toast.success('Document archivé')
      await load()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    }
  }

  if (!s) {
    return (
      <div className="pt-4">
        <SkeletonList rows={4} />
      </div>
    )
  }

  return (
    <div className="space-y-4" data-hpp-shipment={s.number}>
      <AppHeader title={s.number} backHref="/gestion/shipments" />

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <StatusPill status={s.status} />
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setUploadOpen(true)}
              className="rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
              aria-label="Ajouter un document"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden /> Document
            </Button>
            {s.status !== 'DELIVERED' && s.status !== 'CANCELLED' && (
              <Button type="button" size="sm" variant="outline" onClick={() => setTransitionOpen(true)} className="rounded-xl">
                Changer statut
              </Button>
            )}
          </div>
        </div>
        <p className="mt-2 flex items-center gap-2 text-slate-700">
          {s.origin} <ArrowRight className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> {s.destination}
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-600">
          <div>
            <dt className="inline font-medium">Client : </dt>
            <dd className="inline">{s.client.name}</dd>
          </div>
          <div>
            <dt className="inline font-medium">Mode : </dt>
            <dd className="inline">{s.mode}</dd>
          </div>
          {s.carrier && (
            <div>
              <dt className="inline font-medium">Transporteur : </dt>
              <dd className="inline">{s.carrier}</dd>
            </div>
          )}
          {s.trackingNumber && (
            <div>
              <dt className="inline font-medium">N° externe : </dt>
              <dd className="inline font-mono">{s.trackingNumber}</dd>
            </div>
          )}
          {s.weight != null && (
            <div>
              <dt className="inline font-medium">Poids : </dt>
              <dd className="inline">{s.weight} kg</dd>
            </div>
          )}
          {s.dimensions && (
            <div>
              <dt className="inline font-medium">Dim. : </dt>
              <dd className="inline">{s.dimensions} cm</dd>
            </div>
          )}
          <div>
            <dt className="inline font-medium">Créé le : </dt>
            <dd className="inline">{fmtDate(s.createdAt)}</dd>
          </div>
          {s.order && (
            <div>
              <dt className="inline font-medium">Commande : </dt>
              <dd className="inline font-mono">{s.order.number}</dd>
            </div>
          )}
        </dl>
        {s.description && <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{s.description}</p>}
        {s.cancelReason && <p className="mt-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">Annulée : {s.cancelReason}</p>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="Chronologie">
        <h2 className="mb-3 font-semibold text-slate-900">Chronologie</h2>
        <ShipmentTimeline events={s.events} showInternal />
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" aria-label="Documents">
        <h2 className="mb-3 font-semibold text-slate-900">Documents ({s.documents.length})</h2>
        {s.documents.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun document attaché à cette expédition.</p>
        ) : (
          <ul className="space-y-2">
            {s.documents.map((d) => (
              <DocumentRow key={d.id} doc={d} canManage downloadUrl={`/api/gestion/documents/${d.id}/download`} onDelete={archiveDoc} />
            ))}
          </ul>
        )}
      </section>

      <ShipmentTransitionSheet
        open={transitionOpen}
        onOpenChange={setTransitionOpen}
        shipmentId={s.id}
        currentStatus={s.status}
        onDone={load}
      />
      <DocumentUploader open={uploadOpen} onOpenChange={setUploadOpen} clientId={s.client.id} shipmentId={s.id} onDone={load} />
    </div>
  )
}
