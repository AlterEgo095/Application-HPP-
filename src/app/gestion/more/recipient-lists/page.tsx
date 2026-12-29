'use client'

/**
 * /gestion/more/recipient-lists — Phase 8C (D-P8C-6) : CRUD listes de diffusion.
 * Soft delete uniquement (DELETE API pose deletedAt — jamais de hard delete).
 */
import { useCallback, useEffect, useState } from 'react'
import { ListFilter, Pencil, Plus, Trash2, Loader2 } from 'lucide-react'
import { api } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { RecipientListEditor, type RecipientListDraft } from '@/components/hpp/mass-message/recipient-list-editor'

interface ListRow {
  id: string
  name: string
  description?: string | null
  clientIds: string[]
  count: number
  updatedAt: string
  creator?: { name: string }
}

export default function RecipientListsPage() {
  const [items, setItems] = useState<ListRow[] | null>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [draft, setDraft] = useState<RecipientListDraft | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const d = await api<{ items: ListRow[] }>('/api/gestion/recipient-lists')
      setItems(d.items)
    } catch {
      setItems([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  function openCreate() {
    setDraft({ name: '', description: '', clientIds: [] })
    setEditorOpen(true)
  }

  function openEdit(row: ListRow) {
    setDraft({ id: row.id, name: row.name, description: row.description ?? '', clientIds: row.clientIds })
    setEditorOpen(true)
  }

  async function remove(row: ListRow) {
    if (!window.confirm(`Supprimer la liste "${row.name}" ? (suppression douce, réversible côté base)`)) return
    setBusyId(row.id)
    try {
      await api(`/api/gestion/recipient-lists/${row.id}`, { method: 'DELETE' })
      await load()
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Erreur')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between">
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <ListFilter className="h-5 w-5 text-[#0B5FFF]" /> Listes de diffusion
        </h1>
        <button
          type="button"
          onClick={openCreate}
          data-testid="rl-new"
          className="flex items-center gap-1.5 rounded-xl bg-[#0B5FFF] px-3.5 py-2.5 text-sm font-bold text-white"
        >
          <Plus className="h-4 w-4" aria-hidden /> Nouvelle
        </button>
      </header>

      {items === null ? (
        <SkeletonList rows={4} />
      ) : items.length === 0 ? (
        <EmptyState icon={ListFilter} title="Aucune liste" description="Créez des listes nommées (ex : « VIP 2026 ») réutilisables dans le wizard." />
      ) : (
        <ul className="space-y-2" data-testid="rl-list">
          {items.map((l) => (
            <li key={l.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" data-testid="rl-row">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">{l.name}</p>
                <p className="truncate text-[10px] text-slate-500">
                  {l.count} client(s){l.description ? ` · ${l.description}` : ''}
                  {l.creator?.name ? ` · par ${l.creator.name}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(l)}
                  aria-label={`Modifier ${l.name}`}
                  data-testid={`rl-edit-${l.id}`}
                  className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => remove(l)}
                  disabled={busyId === l.id}
                  aria-label={`Supprimer ${l.name}`}
                  className="rounded-full p-2 text-red-500 hover:bg-red-50"
                >
                  {busyId === l.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <RecipientListEditor open={editorOpen} draft={draft} onOpenChange={setEditorOpen} onSaved={load} />
    </div>
  )
}
