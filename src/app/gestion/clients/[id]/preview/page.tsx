'use client'

/**
 * /gestion/clients/[id]/preview — Aperçu portail read-only (Phase 2 §3.10).
 * Banner permanent, toutes les actions désactivées, données via API staff
 * (clientId du path — jamais du body), audit CLIENT_PREVIEW_ACCESS côté serveur.
 */
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Lock, FileText, Package, AlertTriangle, MessageSquare, Receipt, Download } from 'lucide-react'
import { api, fmtDate, fmtMoney } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { StatusPill } from '@/components/hpp/status-pill'

interface PreviewHome {
  client: { id: string; name: string; email?: string | null; status: string; city?: string | null; country?: string | null }
  stats: { shipments: number; quotes: number; documents: number; claims: number; notifications: number }
}

const SECTIONS = [
  { id: 'shipments', label: 'Colis', icon: Package },
  { id: 'quotes', label: 'Devis', icon: Receipt },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'claims', label: 'Réclamations', icon: AlertTriangle },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
] as const

export default function ClientPreviewPage() {
  const params = useParams<{ id: string }>()
  const [home, setHome] = useState<PreviewHome | null>(null)
  const [section, setSection] = useState<string>('shipments')
  const [items, setItems] = useState<{ section: string; data: Record<string, unknown>[] } | null>(null)

  useEffect(() => {
    api<PreviewHome>(`/api/gestion/clients/${params.id}/preview/home`).then(setHome).catch(() => setHome(null))
  }, [params.id])

  useEffect(() => {
    let alive = true
    api<{ items: Record<string, unknown>[] }>(`/api/gestion/clients/${params.id}/preview/${section}`)
      .then((d) => { if (alive) setItems({ section, data: d.items }) })
      .catch(() => { if (alive) setItems({ section, data: [] }) })
    return () => { alive = false }
  }, [params.id, section])

  return (
    <div className="space-y-3">
      {/* Banner permanent (obligatoire §3.10) */}
      <div data-hpp-preview-banner className="flex items-start gap-2 rounded-2xl border border-violet-300 bg-violet-50 p-3 text-sm font-semibold text-violet-900">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>
          Vous voyez le portail de {home?.client.name ?? '…'} en lecture seule — aucune action possible. Cet accès est enregistré (audit).
        </span>
      </div>

      {home ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="font-bold text-slate-900">{home.client.name}</p>
          <p className="text-sm text-slate-600">{home.client.email}</p>
          <div className="mt-2 grid grid-cols-5 gap-2 text-center">
            {(
              [
                ['Colis', home.stats.shipments],
                ['Devis', home.stats.quotes],
                ['Docs', home.stats.documents],
                ['Récl.', home.stats.claims],
                ['Notifs', home.stats.notifications],
              ] as const
            ).map(([l, v]) => (
              <div key={l} className="rounded-lg bg-slate-50 p-1.5">
                <p className="text-sm font-bold text-slate-900">{v}</p>
                <p className="text-[9px] text-slate-500">{l}</p>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <SkeletonList rows={2} />
      )}

      {/* Sections portail */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
        {SECTIONS.map((s) => {
          const Icon = s.icon
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                section === s.id ? 'bg-[#0B5FFF] text-white' : 'bg-white text-slate-600 shadow-sm'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {s.label}
            </button>
          )
        })}
      </div>

      {items === null || items.section !== section ? (
        <SkeletonList rows={4} />
      ) : items.data.length === 0 ? (
        <EmptyState icon={FileText} title="Section vide" description="Ce que le client verrait ici (aucun élément)." />
      ) : (
        <ul className="space-y-2">
          {items.data.map((it, i) => {
            const r = it as Record<string, string | number | null>
            const primary = String(r.number ?? r.reference ?? r.subject ?? r.title ?? r.docType ?? '')
            const secondary = [
              r.origin ? `${r.origin} → ${r.destination}` : null,
              r.total !== undefined && r.total !== null ? fmtMoney(Number(r.total), String(r.currency ?? 'USD')) : null,
              r.sizeBytes ? `${(Number(r.sizeBytes) / 1024).toFixed(0)} Ko` : null,
              r.body ? String(r.body).slice(0, 80) : null,
              r.createdAt ? fmtDate(String(r.createdAt)) : null,
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <li key={String(r.id ?? i)} data-hpp-preview-item className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3 shadow-sm opacity-90">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{primary || '—'}</p>
                  <p className="truncate text-xs text-slate-500">{secondary}</p>
                </div>
                {r.status ? <StatusPill status={String(r.status)} className="scale-90 shrink-0" /> : section === 'documents' ? <Download className="h-4 w-4 text-slate-400" /> : null}
              </li>
            )
          })}
        </ul>
      )}

      <p className="pb-4 text-center text-[10px] text-slate-400">
        Vue miroir du portail client — mutations POST/PATCH/DELETE bloquées côté serveur (403).
      </p>
    </div>
  )
}
