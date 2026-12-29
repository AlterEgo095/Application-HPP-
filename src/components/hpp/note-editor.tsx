'use client'

/** NoteEditor (Phase 2 §3.6) — BottomSheet création/édition : type radio, contenu 2000 max, pin. */
import { useEffect, useState } from 'react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { NOTE_TYPES_CLIENT, TYPE_STYLES_CLIENT } from '@/components/hpp/note-types'

export interface NoteEditorInput {
  id?: string
  type: string
  content: string
  pinned: boolean
}

export function NoteEditor({
  open,
  onOpenChange,
  initial,
  onSave,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  initial: NoteEditorInput
  onSave: (data: { type: string; content: string; pinned: boolean }) => Promise<void>
}) {
  const [type, setType] = useState(initial.type)
  const [content, setContent] = useState(initial.content)
  const [pinned, setPinned] = useState(initial.pinned)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setType(initial.type)
      setContent(initial.content)
      setPinned(initial.pinned)
      setError(null)
    }
  }, [open, initial])

  async function submit() {
    if (!content.trim()) {
      setError('Le contenu est requis')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSave({ type, content: content.trim(), pinned })
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur')
    } finally {
      setSaving(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={initial.id ? 'Modifier la note' : 'Nouvelle note'}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {NOTE_TYPES_CLIENT.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition-colors ${
                type === t ? `${TYPE_STYLES_CLIENT[t]} border-transparent` : 'border-slate-300 bg-white text-slate-600'
              }`}
            >
              {TYPE_STYLES_CLIENT[t] ? t : t}
            </button>
          ))}
        </div>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value.slice(0, 2000))}
          rows={5}
          maxLength={2000}
          placeholder="Contenu de la note (max 2000 caractères)"
          className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]"
        />
        <p className="text-right text-[10px] text-slate-500">{content.length}/2000</p>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
          Épingler cette note
        </label>
        {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <button
          type="button"
          onClick={submit}
          disabled={saving}
          className="w-full rounded-xl bg-[#0B5FFF] py-3 text-sm font-bold text-white disabled:opacity-60"
        >
          {saving ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
    </BottomSheet>
  )
}
