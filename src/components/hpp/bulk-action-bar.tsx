'use client'

/** BulkActionBar (Phase 2 §3.11) — barre sticky multi-select : assigner / archiver / tag / exporter. */
import { UserPlus, Archive, Tag, Download, X } from 'lucide-react'
import { StaffOption } from '@/components/hpp/followup-card'
import { BottomSheet } from '@/components/hpp/bottom-sheet'

export type BulkAction = 'assign' | 'archive' | 'tag' | 'export'

export function BulkActionBar({
  selectedCount,
  onAction,
  onClear,
  disabled = false,
}: {
  selectedCount: number
  onAction: (a: BulkAction) => void
  onClear: () => void
  disabled?: boolean
}) {
  if (selectedCount === 0) return null
  return (
    <div
      data-hpp-bulk-bar
      className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+56px)] z-40 mx-auto w-full max-w-lg px-4"
    >
      <div className={`flex items-center justify-between rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2.5 shadow-2xl ${disabled ? 'opacity-60' : ''}`}>
        <span className="text-xs font-bold text-white">{selectedCount} sélectionné{selectedCount > 1 ? 's' : ''}</span>
        <div className="flex items-center gap-1">
          <BulkBtn label="Assigner" icon={UserPlus} onClick={() => onAction('assign')} disabled={disabled} />
          <BulkBtn label="Archiver" icon={Archive} onClick={() => onAction('archive')} disabled={disabled} />
          <BulkBtn label="Tag" icon={Tag} onClick={() => onAction('tag')} disabled={disabled} />
          <BulkBtn label="CSV" icon={Download} onClick={() => onAction('export')} disabled={disabled} />
          <button type="button" onClick={onClear} aria-label="Désélectionner tout" className="rounded-full p-1.5 text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

function BulkBtn({ label, icon: Icon, onClick, disabled }: { label: string; icon: React.ComponentType<{ className?: string }>; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex flex-col items-center rounded-lg px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  )
}

export function AssignSheet({
  open,
  onOpenChange,
  staff,
  onAssign,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  staff: StaffOption[]
  onAssign: (assigneeId: string | null) => Promise<void>
}) {
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Assigner à">
      <ul className="space-y-1.5 pb-2">
        <li>
          <button
            type="button"
            onClick={async () => {
              await onAssign(null)
              onOpenChange(false)
            }}
            className="w-full rounded-xl border border-slate-200 p-3 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Non assigné
          </button>
        </li>
        {staff.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={async () => {
                await onAssign(s.id)
                onOpenChange(false)
              }}
              className="w-full rounded-xl border border-slate-200 p-3 text-left text-sm font-semibold text-slate-900 hover:bg-slate-50"
            >
              {s.name}
            </button>
          </li>
        ))}
      </ul>
    </BottomSheet>
  )
}
