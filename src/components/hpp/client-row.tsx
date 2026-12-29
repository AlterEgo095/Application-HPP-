'use client'

/**
 * ClientRow (Phase 2 §3.1) — avatar initiales (hash stable), coordonnées,
 * status, badges tags (max 2 + "+N"), activité relative, indicateur tâches
 * en retard (badge rouge) + notes épinglées (icône pin).
 */
import Link from 'next/link'
import { Pin, AlarmClock } from 'lucide-react'
import { StatusPill } from '@/components/hpp/status-pill'

const AVATAR_COLORS = ['#0B5FFF', '#00D4AA', '#FFB020', '#E5484D', '#FF6B35', '#7C3AED', '#0EA5E9', '#30A46C']

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}

function avatarColor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

export interface ClientRowData {
  id: string
  name: string
  email?: string | null
  phone?: string | null
  status: string
  lastActivityAt?: string
  daysSinceActivity?: number
  overdueTasks?: number
  pinnedNotes?: number
  tags?: { tag: string; color: string }[]
  selectable?: boolean
  selected?: boolean
  onToggleSelect?: () => void
}

export function activityLabel(days?: number): string {
  if (days === undefined || days === null) return ''
  if (days <= 0) return "aujourd'hui"
  if (days === 1) return 'hier'
  if (days <= 7) return `il y a ${days}j`
  return ''
}

export function ClientRow({ c }: { c: ClientRowData }) {
  const tags = c.tags ?? []
  const visible = tags.slice(0, 2)
  const extra = tags.length - visible.length
  const rel = activityLabel(c.daysSinceActivity)
  const overdue = c.overdueTasks ?? 0

  return (
    <div className="p-3">
      <div className="flex items-center gap-3">
        {c.selectable && (
          <input
            type="checkbox"
            aria-label={`Sélectionner ${c.name}`}
            checked={c.selected ?? false}
            onChange={() => c.onToggleSelect?.()}
            data-hpp-bulk-checkbox
            className="h-5 w-5 shrink-0 rounded border-slate-300 text-[#0B5FFF]"
          />
        )}
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
          style={{ backgroundColor: avatarColor(c.name) }}
          aria-hidden
        >
          {initials(c.name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p data-hpp-client-name className="truncate font-semibold text-slate-900">{c.name}</p>
            {overdue > 0 && (
              <span
                data-hpp-overdue-badge
                className="flex shrink-0 items-center gap-0.5 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700"
                title={`${overdue} tâche(s) en retard`}
              >
                <AlarmClock className="h-3 w-3" /> {overdue}
              </span>
            )}
            {(c.pinnedNotes ?? 0) > 0 && (
              <Pin className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label={`${c.pinnedNotes} note(s) épinglée(s)`} />
            )}
          </div>
          <p className="truncate text-sm text-slate-600">
            {c.email ?? ''}
            {c.email && c.phone ? ' · ' : ''}
            {c.phone ?? ''}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {visible.map((t) => (
              <span
                key={t.tag}
                className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                style={{ backgroundColor: `${t.color}1A`, color: t.color }}
              >
                {t.tag}
              </span>
            ))}
            {extra > 0 && <span className="text-[10px] font-semibold text-slate-500">+{extra}</span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusPill status={c.status} />
          <span className="text-[10px] text-slate-500">{rel || ''}</span>
        </div>
      </div>
    </div>
  )
}

export function ClientRowLink({ c }: { c: ClientRowData }) {
  return (
    <Link href={`/gestion/clients/${c.id}`} data-hpp-client-row className="block">
      <ClientRow c={c} />
    </Link>
  )
}
