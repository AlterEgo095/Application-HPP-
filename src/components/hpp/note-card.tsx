'use client'

/** NoteCard (Phase 2 §3.6) — type badge + auteur + contenu + pin + menu. */
import { MoreHorizontal, Pin } from 'lucide-react'
import { fmtDate } from '@/lib/hpp-client'
import { BottomSheet } from '@/components/hpp/bottom-sheet'

export interface NoteData {
  id: string
  type: string
  content: string
  pinned: boolean
  createdAt: string
  author: { id: string; name: string }
}

const TYPE_STYLES: Record<string, { label: string; bg: string }> = {
  NOTE: { label: 'Note', bg: 'bg-blue-100 text-blue-800' },
  CALL: { label: 'Appel', bg: 'bg-green-100 text-green-800' },
  EMAIL: { label: 'Email', bg: 'bg-violet-100 text-violet-800' },
  MEETING: { label: 'Réunion', bg: 'bg-amber-100 text-amber-800' },
  OTHER: { label: 'Autre', bg: 'bg-slate-100 text-slate-700' },
}

export function NoteCard({ n, onEdit, onTogglePin, onDelete }: { n: NoteData; onEdit: () => void; onTogglePin: () => void; onDelete: () => void }) {
  const style = TYPE_STYLES[n.type] ?? TYPE_STYLES.OTHER
  return (
    <div data-hpp-note-card className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${style.bg}`}>{style.label}</span>
          <span className="truncate text-xs text-slate-500">{n.author.name} · {fmtDate(n.createdAt)}</span>
          {n.pinned && <Pin className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-label="Épinglée" />}
        </div>
        <NoteMenu onEdit={onEdit} onTogglePin={onTogglePin} onDelete={onDelete} pinned={n.pinned} />
      </div>
      <p data-hpp-note-content className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{n.content}</p>
    </div>
  )
}

function NoteMenu({ onEdit, onTogglePin, onDelete, pinned }: { onEdit: () => void; onTogglePin: () => void; onDelete: () => void; pinned: boolean }) {
  return (
    <details className="relative shrink-0">
      <summary className="list-none rounded-full p-1 text-slate-500 hover:bg-slate-100" aria-label="Menu note">
        <MoreHorizontal className="h-4 w-4" />
      </summary>
      <div className="absolute right-0 top-8 z-20 w-40 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
        <button type="button" onClick={onEdit} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">Modifier</button>
        <button type="button" onClick={onTogglePin} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">
          {pinned ? 'Désépingler' : 'Épingler'}
        </button>
        <button type="button" onClick={onDelete} className="block w-full px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50">Supprimer</button>
      </div>
    </details>
  )
}

export function NoteConfirmDelete({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (v: boolean) => void; onConfirm: () => void }) {
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Supprimer cette note ?">
      <p className="text-sm text-slate-600">La note sera archivée (soft delete) mais restera traçable dans l&apos;AuditLog.</p>
      <div className="mt-4 flex gap-2 pb-2">
        <button type="button" onClick={() => onOpenChange(false)} className="flex-1 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold">Annuler</button>
        <button type="button" onClick={onConfirm} className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white">Supprimer</button>
      </div>
    </BottomSheet>
  )
}
