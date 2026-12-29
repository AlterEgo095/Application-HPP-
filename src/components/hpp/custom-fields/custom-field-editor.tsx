'use client'

/**
 * Phase 8F-2 — <CustomFieldEditor /> BottomSheet créer/éditer (ADMIN only).
 * Label (3-100) · Key (auto-slug éditable, regex ^[a-z][a-z0-9_]*$, unique par
 * entityType, immuable à l'édition) · Type (8 types) · enumValues (ENUM/MULTI)
 * · regex validation · required/visibleInList/filterable toggles · default ·
 * <CustomFieldPreview /> intégré (rendu simulé fiche client).
 */
import { useMemo, useState } from 'react'
import { Loader2, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/hpp-client'
import { CustomFieldValueInput, type CustomFieldDefLite } from './custom-field-value-input'

export interface CustomFieldRow {
  id: string
  entityType: string
  key: string
  label: string
  description: string | null
  fieldType: string
  enumValues: string | null
  validation: string | null
  required: boolean
  defaultValue: string | null
  visibleInList: boolean
  filterable: boolean
  order: number
  isActive: boolean
  createdAt?: string
}

const FIELD_TYPES = [
  { key: 'STRING', label: 'Texte court', icon: 'Aa' },
  { key: 'TEXT', label: 'Texte long', icon: '¶' },
  { key: 'NUMBER', label: 'Nombre', icon: '123' },
  { key: 'DATE', label: 'Date', icon: '📅' },
  { key: 'BOOLEAN', label: 'Oui / Non', icon: '⇄' },
  { key: 'ENUM', label: 'Liste (1 choix)', icon: '▾' },
  { key: 'MULTI_ENUM', label: 'Liste multi', icon: '☰' },
  { key: 'FILE', label: 'Document', icon: '📎' },
] as const

export function slugify(label: string): string {
  const base = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
  return /^[a-z]/.test(base) ? base : `f_${base}`
}

interface Props {
  open: boolean
  onOpenChange: (v: boolean) => void
  entityType: string
  editing: CustomFieldRow | null
  onSaved: () => Promise<void> | void
}

interface FormState {
  label: string
  key: string
  keyTouched: boolean
  description: string
  fieldType: string
  enumValues: string[]
  validation: string
  required: boolean
  visibleInList: boolean
  filterable: boolean
  defaultValue: string
}

const EMPTY: FormState = {
  label: '',
  key: '',
  keyTouched: false,
  description: '',
  fieldType: 'STRING',
  enumValues: [],
  validation: '',
  required: false,
  visibleInList: false,
  filterable: false,
  defaultValue: '',
}

export function CustomFieldEditor({ open, onOpenChange, entityType, editing, onSaved }: Props) {
  // Init lazy depuis les props — le parent remonte le composant via key
  // (`${entityType}-${editing?.id ?? 'new'}`) à chaque ouverture → pas d'effet
  // de synchronisation (rule-safe react-hooks 7.x).
  const [initial] = useState(() => {
    if (!editing) return EMPTY
    let parsedEnum: string[] = []
    try {
      const p: unknown = editing.enumValues ? JSON.parse(editing.enumValues) : []
      if (Array.isArray(p)) parsedEnum = p.filter((v): v is string => typeof v === 'string')
    } catch {
      parsedEnum = []
    }
    return {
      label: editing.label,
      key: editing.key,
      keyTouched: true, // immuable à l'édition
      description: editing.description ?? '',
      fieldType: editing.fieldType,
      enumValues: parsedEnum,
      validation: editing.validation ?? '',
      required: editing.required,
      visibleInList: editing.visibleInList,
      filterable: editing.filterable,
      defaultValue: editing.defaultValue ?? '',
    } satisfies FormState
  })
  const [form, setForm] = useState<FormState>(initial)
  const [enumInput, setEnumInput] = useState('')
  const [saving, setSaving] = useState(false)

  const isEnum = form.fieldType === 'ENUM' || form.fieldType === 'MULTI_ENUM'
  const previewField: CustomFieldDefLite | null = useMemo(() => {
    if (!form.label.trim()) return null
    return {
      id: '__preview__',
      key: form.key || slugify(form.label),
      label: form.label,
      fieldType: form.fieldType,
      required: form.required,
      enumValues: form.enumValues,
      validation: form.validation || null,
      description: form.description || null,
    }
  }, [form])

  function addEnumValue() {
    const v = enumInput.trim()
    if (!v) return
    if (form.enumValues.includes(v)) {
      toast.error('Valeur déjà présente')
      return
    }
    if (form.enumValues.length >= 50) {
      toast.error('Maximum 50 valeurs')
      return
    }
    setForm((f) => ({ ...f, enumValues: [...f.enumValues, v] }))
    setEnumInput('')
  }

  async function save() {
    if (form.label.trim().length < 3) {
      toast.error('Label requis (3-100 caractères)')
      return
    }
    if (isEnum && form.enumValues.length < 2) {
      toast.error('Une liste exige au moins 2 valeurs')
      return
    }
    setSaving(true)
    try {
      if (editing) {
        await api(`/api/gestion/custom-fields/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            label: form.label.trim(),
            description: form.description.trim() || null,
            enumValues: isEnum ? form.enumValues : undefined,
            validation: form.validation.trim() || null,
            required: form.required,
            visibleInList: form.visibleInList,
            filterable: form.filterable,
            defaultValue: form.defaultValue.trim() || null,
          }),
        })
        toast.success('Champ mis à jour')
      } else {
        await api('/api/gestion/custom-fields', {
          method: 'POST',
          body: JSON.stringify({
            entityType,
            key: form.key.trim() || undefined,
            label: form.label.trim(),
            description: form.description.trim() || null,
            fieldType: form.fieldType,
            enumValues: isEnum ? form.enumValues : undefined,
            validation: form.validation.trim() || null,
            required: form.required,
            visibleInList: form.visibleInList,
            filterable: form.filterable,
            defaultValue: form.defaultValue.trim() || null,
          }),
        })
        toast.success('Champ créé')
      }
      onOpenChange(false)
      await onSaved()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Enregistrement impossible')
    } finally {
      setSaving(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={editing ? 'Modifier le champ' : 'Nouveau champ personnalisé'}>
      <div className="space-y-4 pb-4">
        {/* Label */}
        <div className="space-y-1.5">
          <Label htmlFor="cf-label" className="text-xs font-bold text-slate-700">
            Label *
          </Label>
          <Input
            id="cf-label"
            data-testid="cf-editor-label"
            value={form.label}
            onChange={(e) => {
              const label = e.target.value
              setForm((f) => ({ ...f, label, key: f.keyTouched ? f.key : slugify(label) }))
            }}
            placeholder="Secteur d'activité"
            maxLength={100}
            className="min-h-11 rounded-xl"
          />
        </div>

        {/* Key */}
        <div className="space-y-1.5">
          <Label htmlFor="cf-key" className="text-xs font-bold text-slate-700">
            Clé technique {editing ? '(immuable)' : ''}
          </Label>
          <Input
            id="cf-key"
            data-testid="cf-editor-key"
            value={form.key}
            onChange={(e) => setForm((f) => ({ ...f, key: e.target.value.toLowerCase(), keyTouched: true }))}
            placeholder="secteur"
            disabled={!!editing}
            maxLength={40}
            className={`min-h-11 rounded-xl font-mono text-sm ${editing ? 'opacity-60' : ''}`}
          />
          <p className="text-[10px] text-slate-400">Slug ^[a-z][a-z0-9_]*$ — unique par type d&apos;entité</p>
        </div>

        {/* Type (create only — immuable à l'édition) */}
        {!editing && (
          <div className="space-y-1.5">
            <Label className="text-xs font-bold text-slate-700">Type de champ *</Label>
            <div className="grid grid-cols-4 gap-1.5" data-testid="cf-editor-types">
              {FIELD_TYPES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, fieldType: t.key }))}
                  className={`flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border px-1 text-center transition-colors ${
                    form.fieldType === t.key ? 'border-[#0B5FFF] bg-[#0B5FFF]/5 text-[#0B5FFF]' : 'border-slate-200 text-slate-500'
                  }`}
                >
                  <span className="text-sm font-bold">{t.icon}</span>
                  <span className="text-[9px] leading-tight">{t.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* enumValues */}
        {isEnum && (
          <div className="space-y-1.5">
            <Label className="text-xs font-bold text-slate-700">Valeurs de la liste * (2 minimum)</Label>
            <div className="flex gap-2">
              <Input
                data-testid="cf-editor-enum-input"
                value={enumInput}
                onChange={(e) => setEnumInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addEnumValue()
                  }
                }}
                placeholder="Importateur"
                className="min-h-11 flex-1 rounded-xl"
              />
              <Button type="button" onClick={addEnumValue} className="min-h-11 rounded-xl" variant="outline">
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            {form.enumValues.length > 0 && (
              <div className="flex flex-wrap gap-1.5" data-testid="cf-editor-enum-values">
                {form.enumValues.map((v) => (
                  <span key={v} className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                    {v}
                    <button
                      type="button"
                      aria-label={`Retirer ${v}`}
                      onClick={() => setForm((f) => ({ ...f, enumValues: f.enumValues.filter((x) => x !== v) }))}
                      className="rounded-full p-0.5 hover:bg-slate-200"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* validation regex */}
        <div className="space-y-1.5">
          <Label htmlFor="cf-validation" className="text-xs font-bold text-slate-700">
            Regex de validation (optionnel)
          </Label>
          <Input
            id="cf-validation"
            data-testid="cf-editor-validation"
            value={form.validation}
            onChange={(e) => setForm((f) => ({ ...f, validation: e.target.value }))}
            placeholder="^HPP-[0-9]{4}$"
            className="min-h-11 rounded-xl font-mono text-xs"
          />
        </div>

        {/* Toggles */}
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
          {(
            [
              { key: 'required', label: 'Obligatoire', hint: 'Valeur exigée à la saisie', test: 'cf-editor-required' },
              { key: 'visibleInList', label: 'Visible en liste + export CSV', hint: 'Colonne custom_<key>', test: 'cf-editor-visibleInList' },
              { key: 'filterable', label: 'Filtrable', hint: 'Filtre dans la liste clients', test: 'cf-editor-filterable' },
            ] as const
          ).map((t) => (
            <div key={t.key} className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-800">{t.label}</p>
                <p className="text-[10px] text-slate-400">{t.hint}</p>
              </div>
              <Switch
                data-testid={t.test}
                checked={form[t.key]}
                onCheckedChange={(v) => setForm((f) => ({ ...f, [t.key]: v }))}
              />
            </div>
          ))}
        </div>

        {/* defaultValue */}
        <div className="space-y-1.5">
          <Label htmlFor="cf-default" className="text-xs font-bold text-slate-700">
            Valeur par défaut (optionnel)
          </Label>
          <Input
            id="cf-default"
            data-testid="cf-editor-default"
            value={form.defaultValue}
            onChange={(e) => setForm((f) => ({ ...f, defaultValue: e.target.value }))}
            className="min-h-11 rounded-xl"
          />
        </div>

        {/* Preview */}
        {previewField && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3" data-testid="cf-editor-preview">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">Aperçu fiche client</p>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-700">
                {previewField.label}
                {form.required && <span className="ml-1 text-red-500">*</span>}
              </p>
              <CustomFieldValueInput
                field={previewField}
                value={null}
                onChange={() => {}}
                disabled={form.fieldType === 'FILE'}
              />
            </div>
          </div>
        )}

        <Button onClick={save} disabled={saving} className="min-h-11 w-full rounded-xl" data-testid="cf-editor-save">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : editing ? 'Enregistrer' : 'Créer le champ'}
        </Button>
      </div>
    </BottomSheet>
  )
}
