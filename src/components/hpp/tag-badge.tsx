'use client'

/** TagBadge + TagPicker (Phase 2 §3.7) — badge cliquable + BottomSheet sélection/création. */
import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'

export interface TagInfo {
  tag: string
  color: string
}

export function TagBadge({ tag, onRemove }: { tag: TagInfo; onRemove?: () => void }) {
  return (
    <span
      data-hpp-tag-badge={tag.tag}
      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
      style={{ backgroundColor: `${tag.color}1A`, color: tag.color }}
    >
      {tag.tag}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Retirer le tag ${tag.tag}`} className="rounded-full hover:opacity-70">
          <X className="h-3 w-3" />
        </button>
      )}
    </span>
  )
}

export interface GlobalTag extends TagInfo {
  count: number
  predefined?: boolean
}

export const TAG_PALETTE_CLIENT = ['#0B5FFF', '#FFB020', '#00D4AA', '#E5484D', '#FF6B35', '#94A3B8', '#7C3AED', '#0EA5E9']

export function TagPicker({
  open,
  onOpenChange,
  existingTags,
  globalTags,
  onAdd,
  onRemove,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  existingTags: TagInfo[]
  globalTags: GlobalTag[]
  onAdd: (tag: string, color: string) => Promise<void>
  onRemove: (tag: string) => Promise<void>
}) {
  const [newTag, setNewTag] = useState('')
  const [color, setColor] = useState(TAG_PALETTE_CLIENT[0])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setNewTag('')
      setError(null)
    }
  }, [open])

  async function add(tag: string) {
    setBusy(true)
    setError(null)
    try {
      await onAdd(tag, color)
      setNewTag('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur')
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Tags du client">
      <div data-hpp-tag-picker className="space-y-4">
        {existingTags.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Tags actuels — tap pour retirer</p>
            <div className="flex flex-wrap gap-1.5">
              {existingTags.map((t) => (
                <TagBadge key={t.tag} tag={t} onRemove={() => onRemove(t.tag)} />
              ))}
            </div>
          </div>
        )}
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Ajouter un tag</p>
          <div className="flex flex-wrap gap-1.5">
            {globalTags.map((g) => {
              const already = existingTags.some((e) => e.tag.toLowerCase() === g.tag.toLowerCase())
              return (
                <button
                  key={g.tag}
                  type="button"
                  disabled={already || busy}
                  onClick={() => add(g.tag)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40`}
                  style={{ backgroundColor: `${g.color}1A`, color: g.color }}
                >
                  {g.tag}
                  <span className="text-[9px] opacity-70">({g.count})</span>
                  {!already && <Plus className="h-3 w-3" />}
                </button>
              )
            })}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Nouveau tag libre</p>
          <div className="flex gap-2">
            <input
              value={newTag}
              onChange={(e) => setNewTag(e.target.value.slice(0, 40))}
              placeholder="ex: Gros compte"
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#0B5FFF]"
            />
            <button
              type="button"
              onClick={() => newTag.trim() && add(newTag.trim())}
              disabled={!newTag.trim() || busy}
              className="rounded-xl bg-[#0B5FFF] px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              Ajouter
            </button>
          </div>
          <div className="mt-2 flex gap-1.5">
            {TAG_PALETTE_CLIENT.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Couleur ${c}`}
                onClick={() => setColor(c)}
                className={`h-6 w-6 rounded-full ring-2 ${color === c ? 'ring-slate-900' : 'ring-transparent'}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
        {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      </div>
    </BottomSheet>
  )
}
