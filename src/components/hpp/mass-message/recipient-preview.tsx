'use client'

/** Phase 8C — étape 4 : preview OBLIGATOIRE (count + sample 5 + estimé delivery). */
import { Bell, Mail, Smartphone, UserCheck } from 'lucide-react'
import { CATEGORY_META } from './constants'
import type { MassPreview } from '@/lib/hpp-mass-message'

export function RecipientPreview({
  preview,
  category,
  loading,
}: {
  preview: MassPreview | null
  category: keyof typeof CATEGORY_META
  loading: boolean
}) {
  if (loading) {
    return (
      <div className="animate-pulse space-y-2 rounded-2xl border border-slate-200 bg-white p-4" data-testid="mm-preview-loading">
        <div className="h-4 w-1/3 rounded bg-slate-200" />
        <div className="h-10 rounded bg-slate-100" />
        <div className="h-16 rounded bg-slate-100" />
      </div>
    )
  }
  if (!preview) return null
  const meta = CATEGORY_META[category]
  return (
    <div className="space-y-3" data-testid="mm-preview">
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-500">Destinataires confirmés</span>
          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ backgroundColor: `${meta.color}18`, color: meta.color }}>
            {meta.label}
          </span>
        </div>
        <p className="mt-1 text-3xl font-black tabular-nums text-slate-900" data-testid="mm-preview-count">
          {preview.total}
        </p>
        <p className="text-[10px] text-slate-500">
          {preview.breakdown.clients > 0 ? `${preview.breakdown.clients} client(s)` : ''}
          {preview.breakdown.staff > 0 ? `${preview.breakdown.clients > 0 ? ' · ' : ''}${preview.breakdown.staff} membre(s) du personnel` : ''}
          {preview.breakdown.filtered > 0 ? ` · ${preview.breakdown.filtered} entrée(s) filtrée(s) (inactifs/archivés)` : ''}
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-xs font-semibold text-slate-700">Échantillon (5 max)</p>
        <ul className="mt-1.5 space-y-1" data-testid="mm-preview-sample">
          {preview.sample.map((s) => (
            <li key={`${s.kind}-${s.id}`} className="flex items-center gap-2 text-sm text-slate-700">
              <UserCheck className="h-3.5 w-3.5 text-[#0B5FFF]" aria-hidden />
              <span className="truncate font-medium">{s.name}</span>
              <span className="ml-auto rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-500">{s.kind}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-slate-50 p-2.5 text-center">
          <Bell className="mx-auto h-3.5 w-3.5 text-slate-500" aria-hidden />
          <p className="text-sm font-bold tabular-nums text-slate-900">{preview.delivery.inApp}</p>
          <p className="text-[9px] text-slate-500">In-app</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-2.5 text-center">
          <Smartphone className="mx-auto h-3.5 w-3.5 text-slate-500" aria-hidden />
          <p className="text-sm font-bold tabular-nums text-slate-900">{preview.delivery.push}</p>
          <p className="text-[9px] text-slate-500">Push</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-2.5 text-center">
          <Mail className="mx-auto h-3.5 w-3.5 text-slate-500" aria-hidden />
          <p className="text-sm font-bold tabular-nums text-slate-900">{preview.delivery.email}</p>
          <p className="text-[9px] text-slate-500">Email (file)</p>
        </div>
      </div>
    </div>
  )
}
