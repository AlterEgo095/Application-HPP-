'use client'

/** /portail/shipments/[trackingId] — détail + timeline (statuts figés §7.3) + cache offline D19. */
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { ArrowRight, FileText } from 'lucide-react'
import { cachedFetch } from '@/lib/hpp-offline'
import { fmtDateTime } from '@/lib/hpp-client'
import { firePushSignal } from '@/components/ui/NotificationPermissionPrompt'
import { SkeletonList } from '@/components/hpp/empty-state'
import { StatusPill } from '@/components/hpp/status-pill'

interface ShipmentDetail {
  number: string
  trackingId: string
  origin: string
  destination: string
  mode: string
  status: string
  createdAt: string
  updatedAt: string
  events: { id: string; status: string; note?: string; createdAt: string }[]
  documents: { id: string; title?: string; docType: string; createdAt: string }[]
}

const STEPS = ['COLLECTED', 'IN_TRANSIT', 'CUSTOMS', 'DELIVERED']

export default function ShipmentDetailPage() {
  const params = useParams<{ id: string }>()
  const [s, setS] = useState<ShipmentDetail | null>(null)
  const [denied, setDenied] = useState(false)

  useEffect(() => {
    // 1re consultation d'un colis = 1re action utile → autorise le prompt push (D18)
    firePushSignal()
    cachedFetch<{ shipment: ShipmentDetail }>(`/api/portail/shipments/${params.id}`, undefined, {
      cacheKey: `portail-shipment-detail-${params.id}`,
    })
      .then((d) => setS(d.data.shipment))
      .catch(() => setDenied(true))
  }, [params.id])

  if (denied)
    return <p className="rounded-xl bg-red-50 p-4 text-sm text-red-700">Expédition introuvable ou accès refusé.</p>
  if (!s)
    return (
      <div className="pt-4">
        <SkeletonList rows={3} />
      </div>
    )

  const stepIndex = STEPS.indexOf(s.status)

  return (
    <div className="space-y-5">
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <span className="font-mono text-lg font-bold text-slate-900">{s.number}</span>
          <StatusPill status={s.status} />
        </div>
        <p className="mt-2 flex items-center gap-2 text-slate-700">
          {s.origin} <ArrowRight className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> {s.destination}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Mode {s.mode} · créé le {fmtDateTime(s.createdAt)}
        </p>
      </header>

      {/* Progression */}
      <section aria-label="Progression" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 font-semibold text-slate-900">Progression</h2>
        <ol className="flex items-center">
          {STEPS.map((st, i) => (
            <li key={st} className="flex flex-1 items-center last:flex-none">
              <div className="flex flex-col items-center gap-1">
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                    i <= stepIndex && s.status !== 'CANCELLED'
                      ? 'bg-[#0B5FFF] text-white'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {i + 1}
                </span>
                <span className="text-[10px] text-slate-600">{st === 'IN_TRANSIT' ? 'Transit' : st === 'CUSTOMS' ? 'Douane' : st === 'DELIVERED' ? 'Livré' : 'Collecté'}</span>
              </div>
              {i < STEPS.length - 1 && (
                <span className={`mx-1 h-0.5 flex-1 ${i < stepIndex && s.status !== 'CANCELLED' ? 'bg-[#0B5FFF]' : 'bg-slate-200'}`} />
              )}
            </li>
          ))}
        </ol>
      </section>

      {/* Historique */}
      <section aria-label="Historique" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 font-semibold text-slate-900">Historique</h2>
        <ol className="space-y-3">
          {s.events.map((e) => (
            <li key={e.id} className="flex gap-3">
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#0B5FFF]" aria-hidden />
              <div>
                <StatusPill status={e.status} className="scale-90 origin-left" />
                {e.note && <p className="mt-1 text-sm text-slate-600">{e.note}</p>}
                <p className="text-xs text-slate-500">{fmtDateTime(e.createdAt)}</p>
              </div>
            </li>
          ))}
          {s.events.length === 0 && <li className="text-sm text-slate-500">Aucun événement enregistré.</li>}
        </ol>
      </section>

      {/* Documents visibles client (jamais les internes) */}
      <section aria-label="Documents" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 font-semibold text-slate-900">Documents</h2>
        {s.documents.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun document partagé pour le moment.</p>
        ) : (
          <ul className="space-y-2">
            {s.documents.map((d) => (
              <li key={d.id} className="flex items-center gap-2 rounded-xl border border-slate-200 p-3">
                <FileText className="h-4 w-4 text-[#0B5FFF]" aria-hidden />
                <a href={`/api/portail/documents/${d.id}/download`} target="_blank" rel="noopener" className="flex-1 text-sm text-slate-700 underline-offset-2 hover:underline">
                  {d.title ?? d.docType}
                </a>
                <span className="text-xs text-slate-500">{fmtDateTime(d.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
