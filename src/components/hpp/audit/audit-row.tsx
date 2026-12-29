'use client'

/**
 * AuditRow + ActionBadge — ligne journal d'audit (Phase 7.5 GAP-ADMIN-2).
 * Highlight rouge pour actions critiques, meta JSON tronqué expandable.
 */
import { useState } from 'react'
import { ChevronDown, ShieldAlert } from 'lucide-react'
import { RoleBadge } from '@/components/hpp/role-badge'

export interface AuditItem {
  id: string
  actorId: string | null
  actorName: string | null
  actorRole: string | null
  action: string
  entity: string
  entityId: string | null
  meta: string | null
  ip: string | null
  createdAt: string
  critical: boolean
}

/** Badge action coloré selon criticité (critique/normal/info). */
export function ActionBadge({ action, critical }: { action: string; critical: boolean }) {
  const style = critical
    ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
    : action === 'LOGIN' || action === 'LOGOUT' || action === 'LOGIN_FAILED'
      ? 'bg-slate-100 text-slate-600'
      : 'bg-slate-900/90 text-white'
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${style}`}>
      {critical && <ShieldAlert className="h-3 w-3" />}
      {action}
    </span>
  )
}

function initials(name?: string | null) {
  if (!name) return '?'
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
}

export function AuditRow({ item }: { item: AuditItem }) {
  const [expanded, setExpanded] = useState(false)
  const dt = new Date(item.createdAt)
  const hh = String(dt.getUTCHours()).padStart(2, '0')
  const mm = String(dt.getUTCMinutes()).padStart(2, '0')

  return (
    <li
      data-testid={`audit-row-${item.action}`}
      data-critical={String(item.critical)}
      className={`rounded-2xl bg-white p-3 shadow-sm ring-1 ${item.critical ? 'ring-rose-300 bg-rose-50/40' : 'ring-slate-200'}`}
    >
      <button
        type="button"
        className="flex w-full items-start gap-3 text-left"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <span
          aria-hidden
          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${item.actorRole === 'ADMIN' ? 'bg-violet-600' : item.actorRole === 'COMMERCIAL' ? 'bg-[#0B5FFF]' : item.actorRole === 'OPERATIONS' ? 'bg-teal-600' : 'bg-slate-400'}`}
        >
          {initials(item.actorName)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-xs font-semibold text-slate-900">{item.actorName ?? 'Système'}</span>
            {item.actorRole && item.actorRole !== 'SYSTEM' && <RoleBadge role={item.actorRole} />}
            <ActionBadge action={item.action} critical={item.critical} />
          </span>
          <span className="mt-1 block text-[11px] text-slate-500">
            {item.entity}
            {item.entityId ? ` · ${item.entityId.slice(0, 12)}` : ''}
          </span>
          <span className="mt-0.5 block text-[10px] text-slate-400">
            {String(dt.getUTCDate()).padStart(2, '0')}/{String(dt.getUTCMonth() + 1).padStart(2, '0')}/{dt.getUTCFullYear()} {hh}:{mm} UTC{item.ip ? ` · ${item.ip}` : ''}
          </span>
        </span>
        <ChevronDown className={`mt-1 h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>
      {expanded && item.meta && (
        <pre
          data-testid="audit-meta-json"
          className="mt-2 max-h-40 overflow-auto rounded-xl bg-slate-900 p-3 text-[10px] leading-relaxed text-teal-200"
        >
          {JSON.stringify(safeParse(item.meta), null, 2)}
        </pre>
      )}
      {expanded && !item.meta && <p className="mt-2 text-[10px] text-slate-400">Aucune métadonnée.</p>}
    </li>
  )
}

function safeParse(meta: string): unknown {
  try {
    return JSON.parse(meta)
  } catch {
    return meta
  }
}
