'use client'

/** PipelineCard (Phase 2 §3.3) — card kanban QuoteRequest avec badges doublon/converti. */
import Link from 'next/link'
import { Copy, CheckCircle2, ArrowRight } from 'lucide-react'
import { StatusPill } from '@/components/hpp/status-pill'

export interface PipelineCardData {
  id: string
  reference: string
  name: string
  contact: string
  email?: string | null
  service: string
  destination?: string | null
  status: string
  duplicateOfId?: string | null
  convertedClientId?: string | null
  createdAt: string
  onConvert?: () => void
  selectable?: boolean
}

export function relDays(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400_000)
  if (days <= 0) return "aujourd'hui"
  if (days === 1) return 'hier'
  return `il y a ${days}j`
}

export function PipelineCard({ r }: { r: PipelineCardData }) {
  return (
    <div data-hpp-pipeline-card className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-bold text-[#0B5FFF]" data-hpp-pipeline-ref>{r.reference}</span>
        <StatusPill status={r.status} />
      </div>
      <p className="mt-1.5 truncate font-semibold text-slate-900">{r.name}</p>
      <p className="truncate text-xs text-slate-600">{r.email ?? r.contact}</p>
      <p className="mt-0.5 text-xs text-slate-500">
        {r.service}{r.destination ? ` → ${r.destination}` : ''} · {relDays(r.createdAt)}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {r.duplicateOfId && (
          <span className="flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
            <Copy className="h-3 w-3" /> Doublon possible
          </span>
        )}
        {r.convertedClientId && (
          <Link
            href={`/gestion/clients/${r.convertedClientId}`}
            className="flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-800"
            data-hpp-converted-link
          >
            <CheckCircle2 className="h-3 w-3" /> Converti
          </Link>
        )}
      </div>
      {r.onConvert && (r.status === 'NEW' || r.status === 'TRIAGED') && (
        <button
          type="button"
          onClick={r.onConvert}
          data-hpp-convert-btn
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0B5FFF] py-2 text-xs font-bold text-white active:scale-[0.98]"
        >
          Convertir <ArrowRight className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}
