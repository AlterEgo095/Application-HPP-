'use client'

/** Phase 8C (D-P8C-6) — éditeur de liste de diffusion sauvegardée (création/édition).
 *  ClientIds canonisés côté serveur (actifs non-archivés uniquement). */
import { useCallback, useEffect, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { api } from '@/lib/hpp-client'

interface ClientItem { id: string; name: string; company?: string | null }

export interface RecipientListDraft {
  id?: string
  name: string
  description: string
  clientIds: string[]
}

export function RecipientListEditor({
  open,
  draft,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  draft: RecipientListDraft | null
  onOpenChange: (v: boolean) => void
  onSaved: () => void
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [search, setSearch] = useState('')
  const [clients, setClients] = useState<ClientItem[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !draft) return
    setName(draft.name)
    setDescription(draft.description)
    setPicked(new Set(draft.clientIds))
    setSearch('')
    loadClients('')
     
  }, [open, draft])

  const loadClients = useCallback((q: string) => {
    setLoading(true)
    api<{ items: ClientItem[] }>(`/api/gestion/clients?status=ACTIVE&limit=50&page=1&search=${encodeURIComponent(q)}`)
      .then((d) => setClients(d.items))
      .catch(() => setClients([]))
      .finally(() => setLoading(false))
  }, [])

  async function save() {
    if (!draft) return
    setBusy(true)
    try {
      const body = JSON.stringify({ name: name.trim(), description: description.trim() || undefined, clientIds: [...picked] })
      if (draft.id) {
        await api(`/api/gestion/recipient-lists/${draft.id}`, { method: 'PATCH', body })
      } else {
        await api('/api/gestion/recipient-lists', { method: 'POST', body })
      }
      onOpenChange(false)
      onSaved()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Erreur')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={(v) => onOpenChange(v)} title={draft?.id ? 'Modifier la liste' : 'Nouvelle liste de diffusion'}>
      {draft && (
        <div className="space-y-3 pb-2">
          <div>
            <label htmlFor="rl-name" className="text-xs font-semibold text-slate-700">Nom de la liste</label>
            <input
              id="rl-name"
              data-testid="rl-name"
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, 80))}
              placeholder='Ex : "Importateurs Kinshasa"'
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
            />
          </div>
          <div>
            <label htmlFor="rl-desc" className="text-xs font-semibold text-slate-700">Description (optionnel)</label>
            <input
              id="rl-desc"
              data-testid="rl-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, 300))}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Clients ({picked.size} sélectionné(s))</span>
              <span className="text-[10px] text-slate-400">Seuls les clients actifs restent dans la liste</span>
            </div>
            <div className="mt-1 flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2">
              <Search className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  loadClients(e.target.value)
                }}
                placeholder="Rechercher…"
                aria-label="Rechercher un client"
                className="w-full text-sm outline-none"
              />
            </div>
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-1.5" data-testid="rl-clients">
              {loading ? (
                <p className="py-4 text-center"><Loader2 className="mx-auto h-4 w-4 animate-spin text-slate-400" /></p>
              ) : clients.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">Aucun client actif</p>
              ) : (
                clients.map((c) => {
                  const checked = picked.has(c.id)
                  return (
                    <label key={c.id} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        data-testid={`rl-client-${c.id}`}
                        checked={checked}
                        onChange={() => {
                          const next = new Set(picked)
                          if (checked) next.delete(c.id)
                          else next.add(c.id)
                          setPicked(next)
                        }}
                        className="h-4 w-4 accent-[#0B5FFF]"
                        aria-label={c.name}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{c.name}</span>
                      {c.company ? <span className="max-w-[35%] truncate text-[10px] text-slate-400">{c.company}</span> : null}
                    </label>
                  )
                })
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={save}
            disabled={busy || name.trim().length < 1 || picked.size === 0}
            data-testid="rl-save"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B5FFF] py-3 text-sm font-bold text-white disabled:opacity-60"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {draft.id ? 'Mettre à jour' : 'Créer la liste'}
          </button>
        </div>
      )}
    </BottomSheet>
  )
}
