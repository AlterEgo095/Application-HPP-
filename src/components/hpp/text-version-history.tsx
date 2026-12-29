'use client'

/**
 * Phase 8E-2 — historique de versions d'un champ riche (BottomSheet).
 * Liste les 10 dernières versions (date, auteur, aperçu contenu) + bouton
 * « Restaurer » → crée une NOUVELLE version + réapplique sur l'entité.
 * Cibles 44 px, aria-labels, scroll borné (max-h) avec scrollbar custom.
 */
import { useCallback, useEffect, useState } from 'react'
import { History, RotateCcw, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { RichNotesDisplay } from '@/components/hpp/rich-notes-card'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'

export interface TextVersionRow {
  id: string
  entityType: string
  entityId: string
  field: string
  content: string
  version: number
  createdBy: string
  createdAt: string
  author?: { name: string } | null
}

export type VersionedEntityType = 'QUOTE' | 'INVOICE' | 'ORDER' | 'CLIENT_NOTE'

export function TextVersionHistory({
  open,
  onOpenChange,
  entityType,
  entityId,
  field = 'notesPublic',
  title = 'Historique des versions',
  onRestored,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  entityType: VersionedEntityType
  entityId: string
  field?: 'notesPublic' | 'notesInternal' | 'content'
  title?: string
  /** Appelé après restauration avec le contenu restauré (parent recharge). */
  onRestored?: (content: string) => void
}) {
  const [items, setItems] = useState<TextVersionRow[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [restoring, setRestoring] = useState<number | null>(null)

  const load = useCallback(async () => {
    if (!open) return
    setLoading(true)
    try {
      const d = await api<{ items: TextVersionRow[] }>(
        `/api/gestion/text-versions/${entityType}/${entityId}?field=${field}`,
      )
      setItems(d.items)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Historique indisponible')
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [open, entityType, entityId, field])

  useEffect(() => {
    void load()
  }, [load])

  async function restore(version: number) {
    setRestoring(version)
    try {
      const d = await api<{ ok: boolean; content: string; newVersion?: number | null }>(
        `/api/gestion/text-versions/${entityType}/${entityId}/restore`,
        { method: 'POST', body: JSON.stringify({ field, version }) },
      )
      toast.success(`Version ${version} restaurée (nouvelle version ${d.newVersion ?? ''})`)
      onOpenChange(false)
      onRestored?.(d.content)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Restauration impossible')
    } finally {
      setRestoring(null)
    }
  }

  function fmtDate(iso: string): string {
    try {
      return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
    } catch {
      return iso
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={title}>
      <div className="space-y-2" data-hpp-text-version-history>
        {loading ? (
          <div className="flex items-center justify-center py-8" role="status" aria-label="Chargement de l'historique">
            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
          </div>
        ) : !items || items.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">Aucune version enregistrée pour ce champ.</p>
        ) : (
          items.map((v) => (
            <div
              key={v.id}
              className="rounded-xl border border-slate-200 p-3"
              data-hpp-text-version={v.version}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-700">
                  Version {v.version}
                  <span className="ml-2 font-normal text-slate-400">{fmtDate(v.createdAt)}</span>
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={restoring !== null}
                  onClick={() => void restore(v.version)}
                  aria-label={`Restaurer la version ${v.version}`}
                  className="h-9 min-h-9 px-3 text-xs text-[#0B5FFF]"
                  data-hpp-version-restore={v.version}
                >
                  {restoring === v.version ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1 h-3.5 w-3.5" />}
                  Restaurer
                </Button>
              </div>
              <div className="mt-2 max-h-24 overflow-y-auto rounded-lg bg-slate-50 p-2 text-sm [&_a]:text-[#0B5FFF] [&_li]:ml-4 [&_li]:list-disc">
                <RichNotesDisplay value={v.content} className="text-xs text-slate-600" />
              </div>
            </div>
          ))
        )}
        <p className="flex items-center gap-1.5 pt-1 text-[11px] text-slate-400">
          <History className="h-3 w-3" aria-hidden />
          Les 10 dernières versions sont conservées par champ. Restaurer crée une nouvelle version — l&apos;historique n&apos;est jamais réécrit.
        </p>
      </div>
    </BottomSheet>
  )
}
