'use client'

/**
 * /gestion/more/tags — Gestion globale des tags (Phase 2 §3.7).
 * Liste (nom + count + couleur), renommer, changer couleur, supprimer (soft global).
 */
import { useCallback, useEffect, useState } from 'react'
import { Tag, Pencil, Trash2, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/hpp-client'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { TAG_PALETTE_CLIENT } from '@/components/hpp/tag-badge'

interface GlobalTag {
  tag: string
  color: string
  count: number
  predefined?: boolean
}

export default function TagsAdminPage() {
  const [tags, setTags] = useState<GlobalTag[] | null>(null)
  const [edit, setEdit] = useState<GlobalTag | null>(null)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState('#0B5FFF')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const d = await api<{ items: GlobalTag[] }>('/api/gestion/tags')
      setTags(d.items)
    } catch {
      setTags([])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function saveRename() {
    if (!edit) return
    setBusy(true)
    try {
      const r = await api<{ updated: number; removedDuplicates: number }>(
        `/api/gestion/tags/${encodeURIComponent(edit.tag)}`,
        { method: 'PATCH', body: JSON.stringify({ tag: newName.trim(), color: newColor }) },
      )
      toast(`Tag mis à jour (${r.updated} occurrence(s))`, { description: r.removedDuplicates > 0 ? `${r.removedDuplicates} doublon(s) dédupliqué(s)` : undefined })
      setEdit(null)
      load()
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(false)
    }
  }

  async function removeTag(t: GlobalTag) {
    if (!window.confirm(`Supprimer le tag "${t.tag}" ? Les ${t.count} occurrence(s) deviennent "${t.tag} (supprimé)".`)) return
    setBusy(true)
    try {
      await api(`/api/gestion/tags/${encodeURIComponent(t.tag)}`, { method: 'DELETE' })
      toast('Tag supprimé (soft)')
      load()
    } catch (e) {
      toast.error('Erreur', { description: e instanceof Error ? e.message : '' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
          <Tag className="h-5 w-5 text-[#0B5FFF]" /> Tags
        </h1>
        <p className="text-xs text-slate-600">Renommer ou supprimer un tag le propage sur tous les clients concernés.</p>
      </header>

      {tags === null ? (
        <SkeletonList rows={6} />
      ) : tags.length === 0 ? (
        <EmptyState icon={Tag} title="Aucun tag" description="Les tags créés sur les fiches clients apparaissent ici." />
      ) : (
        <ul className="space-y-2">
          {tags.map((t) => (
            <li key={t.tag} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: t.color }} aria-hidden />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{t.tag}</p>
                  <p className="text-[10px] text-slate-500">
                    {t.count} client(s){t.predefined ? ' · prédéfini' : ''}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => { setEdit(t); setNewName(t.tag); setNewColor(t.color) }}
                  aria-label={`Modifier ${t.tag}`}
                  className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => removeTag(t)}
                  disabled={busy}
                  aria-label={`Supprimer ${t.tag}`}
                  className="rounded-full p-2 text-red-500 hover:bg-red-50"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Édition renommage + couleur */}
      <BottomSheet open={edit !== null} onOpenChange={(v) => { if (!v) setEdit(null) }} title="Modifier le tag">
        {edit && (
          <div className="space-y-3 pb-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value.slice(0, 40))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]"
              aria-label="Nouveau nom du tag"
            />
            <div className="flex gap-1.5">
              {TAG_PALETTE_CLIENT.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Couleur ${c}`}
                  onClick={() => setNewColor(c)}
                  className={`h-7 w-7 rounded-full ring-2 ${newColor === c ? 'ring-slate-900' : 'ring-transparent'}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <button type="button" onClick={saveRename} disabled={busy || newName.trim().length < 1} className="w-full rounded-xl bg-[#0B5FFF] py-3 text-sm font-bold text-white disabled:opacity-60">
              {busy ? 'Mise à jour…' : 'Mettre à jour partout'}
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  )
}
