'use client'

/**
 * Phase 8F-2 — /gestion/more/custom-fields — gestion des champs personnalisés.
 * Liste groupée par entityType (4 sections CLIENT/QUOTE/SHIPMENT/ORDER —
 * D-P8F-5), création/édition BottomSheet (ADMIN), archive soft (valeurs
 * conservées), réactivation, réordre drag & drop (@dnd-kit — PATCH order).
 * Lecture : tout staff · Écriture définitions : ADMIN only (D-P8F-7).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Archive, ArchiveRestore, GripVertical, Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { SkeletonList, EmptyState } from '@/components/hpp/empty-state'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { CustomFieldEditor, type CustomFieldRow } from '@/components/hpp/custom-fields/custom-field-editor'
import { CustomFieldValueInput } from '@/components/hpp/custom-fields/custom-field-value-input'

const ENTITY_SECTIONS = [
  { key: 'CLIENT', label: 'Clients', hint: 'Fiche client — section « Champs personnalisés »' },
  { key: 'QUOTE', label: 'Devis', hint: 'Extensible — UI devis à venir' },
  { key: 'SHIPMENT', label: 'Colis', hint: 'Extensible — UI colis à venir' },
  { key: 'ORDER', label: 'Commandes', hint: 'Extensible — UI commandes à venir' },
] as const

const TYPE_LABELS: Record<string, string> = {
  STRING: 'Texte court',
  TEXT: 'Texte long',
  NUMBER: 'Nombre',
  DATE: 'Date',
  BOOLEAN: 'Oui/Non',
  ENUM: 'Liste',
  MULTI_ENUM: 'Liste multi',
  FILE: 'Document',
}

interface CardProps {
  field: CustomFieldRow
  isAdmin: boolean
  onEdit: (f: CustomFieldRow) => void
  onArchive: (f: CustomFieldRow) => Promise<void>
  onRestore: (f: CustomFieldRow) => Promise<void>
}

function SortableFieldCard({ field, isAdmin, onEdit, onArchive, onRestore }: CardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.id, disabled: !isAdmin })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : undefined,
  }
  const enumValues = useMemo<string[]>(() => {
    if (!field.enumValues) return []
    try {
      const p: unknown = JSON.parse(field.enumValues)
      return Array.isArray(p) ? p.filter((v): v is string => typeof v === 'string') : []
    } catch {
      return []
    }
  }, [field.enumValues])

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-2xl border bg-white p-3.5 ${field.isActive ? 'border-slate-200' : 'border-slate-200 bg-slate-50 opacity-70'}`}
      data-testid={`cf-card-${field.key}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          {isAdmin && field.isActive && (
            <button
              type="button"
              className="mt-0.5 cursor-grab touch-none rounded p-0.5 text-slate-300 hover:text-slate-500 active:cursor-grabbing"
              aria-label="Réordonner"
              {...attributes}
              {...listeners}
            >
              <GripVertical className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">
              {field.label}
              {field.required && <span className="ml-1 text-red-500">*</span>}
              {!field.isActive && <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-bold text-slate-600">ARCHIVÉ</span>}
            </p>
            <p className="truncate font-mono text-[10px] text-slate-400">
              {field.key} · {TYPE_LABELS[field.fieldType] ?? field.fieldType}
            </p>
            <div className="mt-1 flex flex-wrap gap-1">
              {field.visibleInList && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">EXPORT</span>}
              {field.filterable && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-700">FILTRE</span>}
              {field.required && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[9px] font-bold text-red-700">REQUIS</span>}
            </div>
          </div>
        </div>
        {isAdmin && (
          <div className="flex shrink-0 gap-1">
            {field.isActive ? (
              <>
                <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Modifier ${field.label}`} onClick={() => onEdit(field)}>
                  <Pencil className="h-4 w-4 text-slate-500" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9"
                  aria-label={`Archiver ${field.label}`}
                  data-testid={`cf-archive-${field.key}`}
                  onClick={() => void onArchive(field)}
                >
                  <Archive className="h-4 w-4 text-red-400" />
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                aria-label={`Réactiver ${field.label}`}
                data-testid={`cf-restore-${field.key}`}
                onClick={() => void onRestore(field)}
              >
                <ArchiveRestore className="h-4 w-4 text-emerald-500" />
              </Button>
            )}
          </div>
        )}
      </div>
      {/* Preview rendu fiche */}
      <div className="mt-2 border-t border-dashed border-slate-200 pt-2">
        <CustomFieldValueInput
          field={{
            id: field.id,
            key: field.key,
            label: field.label,
            fieldType: field.fieldType,
            required: field.required,
            enumValues,
            validation: field.validation,
            description: field.description,
          }}
          value={null}
          onChange={() => {}}
          disabled
        />
      </div>
    </div>
  )
}

export default function CustomFieldsPage() {
  const [items, setItems] = useState<CustomFieldRow[] | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editorEntity, setEditorEntity] = useState<string>('CLIENT')
  const [editing, setEditing] = useState<CustomFieldRow | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))

  const load = useCallback(async () => {
    try {
      const d = await api<{ items: CustomFieldRow[] }>('/api/gestion/custom-fields?includeInactive=1')
      setItems(d.items)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Chargement impossible')
      setItems([])
    }
  }, [])

  useEffect(() => {
    // Pattern rule-safe (react-hooks 7.x set-state-in-effect) : setState UNIQUEMENT
    // dans les callbacks async (.then/.catch) — jamais via une fonction appelée
    // synchro dans le corps de l'effet. `load` reste pour les rechargements manuels.
    let cancelled = false
    api<{ items: CustomFieldRow[] }>('/api/gestion/custom-fields?includeInactive=1')
      .then((d) => {
        if (!cancelled) setItems(d.items)
      })
      .catch(() => {
        if (!cancelled) setItems([])
        toast.error('Chargement impossible')
      })
    // Sonde RBAC silencieuse (pattern 8E) : POST 403 → COMMERCIAL/OPERATIONS lecture seule
    // label unique par montage → key slug unique (jamais de KEY_CONFLICT après archive)
    api<{ definition?: { id: string } }>('/api/gestion/custom-fields', {
      method: 'POST',
      body: JSON.stringify({ entityType: 'CLIENT', label: `__probe__ ${Date.now()}`, fieldType: 'STRING' }),
    })
      .then((d) => {
        if (cancelled) return
        setIsAdmin(true)
        if (d.definition?.id) void api(`/api/gestion/custom-fields/${d.definition.id}`, { method: 'DELETE' }).catch(() => {})
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const byEntity = useMemo(() => {
    const map = new Map<string, CustomFieldRow[]>()
    for (const s of ENTITY_SECTIONS) {
      map.set(
        s.key,
        (items ?? [])
          .filter((f) => f.entityType === s.key && (showArchived || f.isActive))
          .sort((a, b) => a.order - b.order || (a.createdAt ?? '').localeCompare(b.createdAt ?? '')),
      )
    }
    return map
  }, [items, showArchived])

  function openCreate(entityType: string) {
    setEditing(null)
    setEditorEntity(entityType)
    setEditorOpen(true)
  }

  function openEdit(f: CustomFieldRow) {
    setEditing(f)
    setEditorEntity(f.entityType)
    setEditorOpen(true)
  }

  async function archive(f: CustomFieldRow) {
    if (!window.confirm(`Archiver « ${f.label} » ? (soft-delete — les valeurs existantes sont conservées)`)) return
    try {
      await api(`/api/gestion/custom-fields/${f.id}`, { method: 'DELETE' })
      toast.success('Champ archivé (valeurs conservées)')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Archivage impossible')
    }
  }

  async function restore(f: CustomFieldRow) {
    try {
      await api(`/api/gestion/custom-fields/${f.id}`, { method: 'POST' })
      toast.success('Champ réactivé')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Réactivation impossible')
    }
  }

  async function onDragEnd(entityType: string, event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const current = byEntity.get(entityType) ?? []
    const oldIndex = current.findIndex((f) => f.id === active.id)
    const newIndex = current.findIndex((f) => f.id === over.id)
    if (oldIndex < 0 || newIndex < 0) return
    const reordered = arrayMove(current, oldIndex, newIndex)
    // optimistic update
    setItems((prev) => {
      const others = (prev ?? []).filter((f) => f.entityType !== entityType)
      const updated = reordered.map((f, i) => ({ ...f, order: i }))
      return [...others, ...updated]
    })
    try {
      await Promise.all(reordered.map((f, i) => api(`/api/gestion/custom-fields/${f.id}`, { method: 'PATCH', body: JSON.stringify({ order: i }) })))
      toast.success('Ordre mis à jour')
    } catch {
      toast.error('Réordre impossible')
      await load()
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <AppHeader title="Champs personnalisés" backHref="/gestion/more" />
      <main className="mx-auto max-w-lg space-y-4 px-4 pt-4">
        <p className="text-xs text-slate-500">
          Enrichissez les fiches avec vos propres champs (8 types). Visibles en fiche, filtres liste et export CSV.
        </p>

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="text-xs font-bold text-slate-500 underline"
            data-testid="cf-toggle-archived"
          >
            {showArchived ? 'Masquer les archivés' : 'Afficher les archivés'}
          </button>
          <span className="text-[10px] text-slate-400">{isAdmin ? 'Édition ADMIN' : 'Lecture seule'}</span>
        </div>

        {items === null ? (
          <SkeletonList rows={3} />
        ) : (
          ENTITY_SECTIONS.map((section) => {
            const fields = byEntity.get(section.key) ?? []
            return (
              <section key={section.key} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid={`cf-section-${section.key}`}>
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">{section.label}</h2>
                    <p className="text-[10px] text-slate-400">{section.hint}</p>
                  </div>
                  {isAdmin && fields.length < 20 && (
                    <Button size="sm" onClick={() => openCreate(section.key)} className="min-h-9 rounded-xl" data-testid={`cf-create-${section.key}`}>
                      <Plus className="h-4 w-4" /> Ajouter
                    </Button>
                  )}
                </div>
                {fields.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">Aucun champ{isAdmin ? ' — ajoutez le premier.' : '.'}</p>
                ) : (
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => void onDragEnd(section.key, e)}>
                    <SortableContext items={fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
                      <div className="mt-3 space-y-2">
                        {fields.map((f) => (
                          <SortableFieldCard key={f.id} field={f} isAdmin={isAdmin} onEdit={openEdit} onArchive={archive} onRestore={restore} />
                        ))}
                      </div>
                    </SortableContext>
                  </DndContext>
                )}
              </section>
            )
          })
        )}

        {(items ?? []).length === 0 && items !== null && (
          <EmptyState icon={Plus} title="Aucun champ personnalisé" description={isAdmin ? 'Créez le premier champ pour la fiche client.' : 'Contactez un administrateur.'} />
        )}
      </main>

      <CustomFieldEditor
        key={`${editorEntity}-${editing?.id ?? 'new'}`}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        entityType={editorEntity}
        editing={editing}
        onSaved={load}
      />
    </div>
  )
}
