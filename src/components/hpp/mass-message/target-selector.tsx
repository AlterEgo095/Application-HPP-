'use client'

/** Phase 8C — étape 3 du wizard : cible (D-P8C-2, 5 types) + comptage live.
 *  Le comptage passe par /recipients-preview (résolution serveur, jamais deviné côté client). */
import { useCallback, useEffect, useState } from 'react'
import { Users, Building2, Tag as TagIcon, ListFilter, Hand, Loader2 } from 'lucide-react'
import { api } from '@/lib/hpp-client'
import { TARGET_META } from './constants'
import type { MassTargetType } from '@/lib/hpp-mass-message'

interface TagItem { tag: string; count: number }
interface ListSummary { id: string; name: string; count: number }
interface ClientItem { id: string; name: string; email?: string | null; company?: string | null }
interface CountRes { ok: boolean; total: number; breakdown: { clients: number; staff: number; filtered: number } }

const TYPES: MassTargetType[] = ['ALL_CLIENTS', 'ALL_STAFF', 'TAG', 'GROUP', 'CUSTOM_LIST']
const TYPE_ICONS = { ALL_CLIENTS: Building2, ALL_STAFF: Users, TAG: TagIcon, GROUP: ListFilter, CUSTOM_LIST: Hand } as const

export interface TargetSelection {
  targetType: MassTargetType | null
  targetData: Record<string, unknown>
}

export function TargetSelector({
  selection,
  onChange,
}: {
  selection: TargetSelection
  onChange: (s: TargetSelection) => void
}) {
  const [tags, setTags] = useState<TagItem[]>([])
  const [lists, setLists] = useState<ListSummary[]>([])
  const [clients, setClients] = useState<ClientItem[]>([])
  const [clientsDone, setClientsDone] = useState(false)
  const [clientSearch, setClientSearch] = useState('')
  const [count, setCount] = useState<CountRes | null>(null)
  const [counting, setCounting] = useState(false)

  function loadClients(search: string) {
    setClientsDone(false)
    api<{ items: ClientItem[] }>(`/api/gestion/clients?status=ACTIVE&limit=50&page=1&search=${encodeURIComponent(search)}`)
      .then((d) => {
        setClients(d.items)
        setClientsDone(true)
      })
      .catch(() => setClientsDone(true))
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if (selection.targetType === 'TAG') {
        api<{ items: TagItem[] }>('/api/gestion/tags').then((d) => setTags(d.items)).catch(() => setTags([]))
      }
      if (selection.targetType === 'GROUP') {
        api<{ items: ListSummary[] }>('/api/gestion/recipient-lists').then((d) => setLists(d.items)).catch(() => setLists([]))
      }
      if (selection.targetType === 'CUSTOM_LIST') {
        loadClients('')
      }
    }, 0)
    return () => clearTimeout(t)
  }, [selection.targetType])

  const countUrl = useCallback((): string | null => {
    const t = selection.targetType
    if (!t) return null
    if (t === 'TAG' && !String(selection.targetData.tag ?? '').trim()) return null
    if (t === 'GROUP' && !String(selection.targetData.listId ?? '').trim()) return null
    if (t === 'CUSTOM_LIST' && (!Array.isArray(selection.targetData.clientIds) || (selection.targetData.clientIds as string[]).length === 0)) return null
    const p = new URLSearchParams({ targetType: t })
    if (t === 'TAG') p.set('tag', String(selection.targetData.tag))
    if (t === 'GROUP') p.set('listId', String(selection.targetData.listId))
    if (t === 'CUSTOM_LIST') p.set('clientIds', (selection.targetData.clientIds as string[]).join(','))
    return `/api/gestion/messages-bulk/recipients-preview?${p.toString()}`
  }, [selection])

  // Comptage live debouncé — tout setState différé (règle react-hooks set-state-in-effect)
  useEffect(() => {
    const url = countUrl()
    const t = setTimeout(() => {
      if (!url) {
        setCount(null)
        return
      }
      setCounting(true)
      api<CountRes>(url)
        .then(setCount)
        .catch(() => setCount(null))
        .finally(() => setCounting(false))
    }, url ? 400 : 0)
    return () => clearTimeout(t)
  }, [countUrl])

  const pickedIds = (selection.targetData.clientIds as string[] | undefined) ?? []

  return (
    <div className="space-y-3" data-testid="mm-target-selector">
      <div className="space-y-2">
        {TYPES.map((t) => {
          const meta = TARGET_META[t]
          const Icon = TYPE_ICONS[t]
          const selected = selection.targetType === t
          return (
            <button
              key={t}
              type="button"
              data-testid={`mm-target-${t}`}
              onClick={() => onChange({ targetType: t, targetData: {} })}
              aria-pressed={selected}
              className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-transform active:scale-[0.99] ${
                selected ? 'border-[#0B5FFF] bg-blue-50/60 ring-1 ring-[#0B5FFF]' : 'border-slate-200 bg-white'
              }`}
            >
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${selected ? 'bg-[#0B5FFF]' : 'bg-slate-100'}`}>
                <Icon className={`h-4 w-4 ${selected ? 'text-white' : 'text-slate-600'}`} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-slate-900">{meta.label}</span>
                <span className="block text-[10px] text-slate-500">{meta.hint}</span>
              </span>
            </button>
          )
        })}
      </div>

      {/* Sélecteur TAG */}
      {selection.targetType === 'TAG' && (
        <div>
          <label htmlFor="mm-target-tag" className="text-xs font-semibold text-slate-700">Tag ciblé</label>
          <select
            id="mm-target-tag"
            data-testid="mm-target-tag"
            value={String(selection.targetData.tag ?? '')}
            onChange={(e) => onChange({ ...selection, targetData: { tag: e.target.value } })}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
          >
            <option value="">— Choisir un tag —</option>
            {tags.map((t) => (
              <option key={t.tag} value={t.tag}>{t.tag} ({t.count})</option>
            ))}
          </select>
        </div>
      )}

      {/* Sélecteur GROUP */}
      {selection.targetType === 'GROUP' && (
        <div>
          <label htmlFor="mm-target-list" className="text-xs font-semibold text-slate-700">Liste sauvegardée</label>
          {lists.length === 0 ? (
            <p className="mt-1 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
              Aucune liste — créez-en une depuis « Plus → Listes de diffusion ».
            </p>
          ) : (
            <select
              id="mm-target-list"
              data-testid="mm-target-list"
              value={String(selection.targetData.listId ?? '')}
              onChange={(e) => onChange({ ...selection, targetData: { listId: e.target.value } })}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
            >
              <option value="">— Choisir une liste —</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>{l.name} ({l.count})</option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* Sélecteur CUSTOM_LIST */}
      {selection.targetType === 'CUSTOM_LIST' && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
          <input
            data-testid="mm-clients-search"
            value={clientSearch}
            onChange={(e) => {
              setClientSearch(e.target.value)
              loadClients(e.target.value)
            }}
            placeholder="Rechercher un client…"
            aria-label="Rechercher un client"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#0B5FFF]"
          />
          <div className="max-h-64 space-y-1 overflow-y-auto" data-testid="mm-clients-list">
            {!clientsDone ? (
              <p className="py-4 text-center text-xs text-slate-400"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></p>
            ) : clients.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">Aucun client actif trouvé</p>
            ) : (
              clients.map((c) => {
                const checked = pickedIds.includes(c.id)
                return (
                  <label key={c.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      data-testid={`mm-client-${c.id}`}
                      checked={checked}
                      onChange={() => {
                        const next = checked ? pickedIds.filter((x) => x !== c.id) : [...pickedIds, c.id]
                        onChange({ ...selection, targetData: { clientIds: next } })
                      }}
                      className="h-4 w-4 accent-[#0B5FFF]"
                      aria-label={c.name}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-800">{c.name}</span>
                      {c.company ? <span className="block truncate text-[10px] text-slate-400">{c.company}</span> : null}
                    </span>
                  </label>
                )
              })
            )}
          </div>
        </div>
      )}

      {/* Comptage live */}
      <div className="flex items-center justify-between rounded-2xl bg-slate-900 px-4 py-3 text-white" data-testid="mm-live-count">
        <span className="text-xs font-medium text-slate-300">Destinataires</span>
        {counting && !count ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-label="Comptage" />
        ) : count ? (
          <span className="text-lg font-black tabular-nums">
            {count.total}
            <span className="ml-2 text-[10px] font-medium text-slate-400">
              {count.breakdown.clients > 0 ? `${count.breakdown.clients} client(s)` : ''}
              {count.breakdown.staff > 0 ? `${count.breakdown.clients > 0 ? ' · ' : ''}${count.breakdown.staff} staff` : ''}
              {count.breakdown.filtered > 0 ? ` · ${count.breakdown.filtered} filtré(s)` : ''}
            </span>
          </span>
        ) : (
          <span className="text-xs text-slate-500">—</span>
        )}
      </div>
    </div>
  )
}
