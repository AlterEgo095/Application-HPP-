'use client'

/** FollowUpCard + FollowUpEditor (Phase 2 §3.8) — checkbox, échéance, assigné, menu. */
import { useEffect, useState } from 'react'
import { MoreHorizontal, AlarmClock, CalendarClock } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { fmtDate } from '@/lib/hpp-client'

export interface FollowUpData {
  id: string
  title: string
  description?: string | null
  dueAt: string
  status: string
  assignee?: { id: string; name: string }
  client?: { id: string; name: string; email?: string | null }
  bucket?: 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'DONE' | 'CANCELLED'
}

export function dueLabel(iso: string, bucket?: string): { label: string; tone: string } {
  if (bucket === 'OVERDUE') return { label: `En retard (${fmtDate(iso)})`, tone: 'text-red-700 font-semibold' }
  if (bucket === 'TODAY') return { label: "Aujourd'hui", tone: 'text-orange-700 font-semibold' }
  if (bucket === 'DONE') return { label: `Fait le ${fmtDate(iso)}`, tone: 'text-slate-500' }
  const days = Math.ceil((new Date(iso).getTime() - Date.now()) / 86400_000)
  if (days === 1) return { label: 'Demain', tone: 'text-slate-600' }
  if (days > 1 && days <= 7) return { label: `dans ${days}j`, tone: 'text-slate-600' }
  return { label: fmtDate(iso), tone: 'text-slate-600' }
}

const BUCKET_STYLES: Record<string, string> = {
  OVERDUE: 'border-red-200 bg-red-50/60',
  TODAY: 'border-amber-200 bg-amber-50/60',
  UPCOMING: 'border-slate-200 bg-white',
  DONE: 'border-slate-200 bg-slate-50 opacity-75',
  CANCELLED: 'border-slate-200 bg-slate-50 opacity-60',
}

export function FollowUpCard({
  t,
  onToggleDone,
  onEdit,
  onCancel,
  showClient = false,
}: {
  t: FollowUpData
  onToggleDone?: () => void
  onEdit?: () => void
  onCancel?: () => void
  showClient?: boolean
}) {
  const bucket = t.bucket ?? 'UPCOMING'
  const due = dueLabel(t.dueAt, bucket)
  return (
    <div data-hpp-followup-card className={`rounded-2xl border p-3 shadow-sm ${BUCKET_STYLES[bucket]}`}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          aria-label={`Marquer ${t.title} comme fait`}
          checked={t.status === 'DONE'}
          onChange={() => onToggleDone?.()}
          disabled={t.status === 'CANCELLED'}
          className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 text-[#0B5FFF]"
        />
        <div className="min-w-0 flex-1">
          <p data-hpp-followup-title className={`text-sm font-semibold ${t.status === 'DONE' ? 'line-through text-slate-500' : 'text-slate-900'}`}>
            {t.title}
          </p>
          {t.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{t.description}</p>}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span data-hpp-followup-due className={`flex items-center gap-1 ${due.tone}`}>
              {bucket === 'OVERDUE' ? <AlarmClock className="h-3 w-3" /> : <CalendarClock className="h-3 w-3" />}
              {due.label}
            </span>
            {showClient && t.client && <span className="text-slate-500">· {t.client.name}</span>}
            {t.assignee && <span className="text-slate-500">· {t.assignee.name}</span>}
          </div>
        </div>
        {t.status !== 'DONE' && (onEdit || onCancel) && <FollowUpMenu onEdit={onEdit} onCancel={onCancel} />}
      </div>
    </div>
  )
}

function FollowUpMenu({ onEdit, onCancel }: { onEdit?: () => void; onCancel?: () => void }) {
  return (
    <details className="relative shrink-0">
      <summary className="list-none rounded-full p-1 text-slate-500 hover:bg-slate-100" aria-label="Menu tâche">
        <MoreHorizontal className="h-4 w-4" />
      </summary>
      <div className="absolute right-0 top-8 z-20 w-40 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
        {onEdit && <button type="button" onClick={onEdit} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">Modifier</button>}
        {onEdit && <button type="button" onClick={onEdit} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">Marquer fait</button>}
        {onCancel && <button type="button" onClick={onCancel} className="block w-full px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50">Annuler</button>}
      </div>
    </details>
  )
}

export interface StaffOption {
  id: string
  name: string
}

export function FollowUpEditor({
  open,
  onOpenChange,
  initial,
  staff,
  onSave,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  initial: { id?: string; title: string; description?: string | null; dueAt: string; assigneeId: string }
  staff: StaffOption[]
  onSave: (data: { title: string; description: string; dueAt: string; assigneeId: string }) => Promise<void>
}) {
  const [title, setTitle] = useState(initial.title)
  const [description, setDescription] = useState(initial.description ?? '')
  const [dueAt, setDueAt] = useState(initial.dueAt.slice(0, 16))
  const [assigneeId, setAssigneeId] = useState(initial.assigneeId)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setTitle(initial.title)
      setDescription(initial.description ?? '')
      setDueAt(initial.dueAt.slice(0, 16))
      setAssigneeId(initial.assigneeId)
      setError(null)
    }
  }, [open, initial])

  async function submit() {
    if (!title.trim()) return setError('Titre requis')
    if (!dueAt) return setError('Échéance requise')
    setSaving(true)
    setError(null)
    try {
      await onSave({ title: title.trim(), description: description.trim(), dueAt: new Date(dueAt).toISOString(), assigneeId })
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur')
    } finally {
      setSaving(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={initial.id ? 'Modifier la tâche' : 'Nouvelle tâche'}>
      <div className="space-y-3">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value.slice(0, 100))}
          maxLength={100}
          placeholder="Titre (ex: Rappeler pour devis en attente)"
          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
        />
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value.slice(0, 500))}
          rows={3}
          maxLength={500}
          placeholder="Description (optionnel, max 500)"
          className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]"
        />
        <div>
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Assigné à</p>
          <div className="flex flex-wrap gap-1.5">
            {staff.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setAssigneeId(s.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold border ${
                  assigneeId === s.id ? 'border-transparent bg-[#0B5FFF] text-white' : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">Échéance</span>
          <input
            type="datetime-local"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
          />
        </label>
        {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <button type="button" onClick={submit} disabled={saving} className="w-full rounded-xl bg-[#0B5FFF] py-3 text-sm font-bold text-white disabled:opacity-60">
          {saving ? 'Enregistrement…' : 'Créer'}
        </button>
      </div>
    </BottomSheet>
  )
}
