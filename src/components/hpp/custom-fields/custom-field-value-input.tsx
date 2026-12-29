'use client'

/**
 * Phase 8F-2 — <CustomFieldValueInput /> : input adapté selon fieldType (8 types,
 * D-P8F-3). STRING → input · TEXT → textarea · NUMBER → input number · DATE →
 * date · BOOLEAN → switch · ENUM → select · MULTI_ENUM → chips · FILE →
 * input documentId (pipeline 8A — l'upload est fait par /gestion/documents).
 * Min-touch : 44px de haut sur les contrôles (standards UI HPP).
 */
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'

export interface CustomFieldDefLite {
  id: string
  key: string
  label: string
  fieldType: string
  required: boolean
  enumValues: string[]
  validation: string | null
  description: string | null
}

interface Props {
  field: CustomFieldDefLite
  value: unknown
  onChange: (fieldId: string, value: unknown) => void
  invalid?: boolean
  disabled?: boolean
}

export function CustomFieldValueInput({ field, value, onChange, invalid, disabled }: Props) {
  const testId = `cf-input-${field.key}`
  switch (field.fieldType) {
    case 'TEXT':
      return (
        <Textarea
          data-testid={testId}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(field.id, e.target.value)}
          maxLength={5000}
          rows={3}
          disabled={disabled}
          aria-invalid={invalid}
          className={`min-h-11 rounded-xl ${invalid ? 'border-red-400' : ''}`}
        />
      )
    case 'NUMBER':
      return (
        <Input
          data-testid={testId}
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={value === null || value === undefined ? '' : String(value)}
          onChange={(e) => onChange(field.id, e.target.value === '' ? null : e.target.value)}
          disabled={disabled}
          aria-invalid={invalid}
          className={`min-h-11 rounded-xl ${invalid ? 'border-red-400' : ''}`}
          placeholder="> 0"
        />
      )
    case 'DATE':
      return (
        <Input
          data-testid={testId}
          type="date"
          value={typeof value === 'string' ? value.slice(0, 10) : ''}
          onChange={(e) => onChange(field.id, e.target.value === '' ? null : e.target.value)}
          disabled={disabled}
          aria-invalid={invalid}
          className={`min-h-11 rounded-xl ${invalid ? 'border-red-400' : ''}`}
        />
      )
    case 'BOOLEAN':
      return (
        <div className="flex min-h-11 items-center justify-between rounded-xl border border-slate-200 px-3">
          <Label htmlFor={`cf-bool-${field.id}`} className="text-sm text-slate-600">
            {value === true ? 'Oui' : value === false ? 'Non' : 'Non renseigné'}
          </Label>
          <Switch
            id={`cf-bool-${field.id}`}
            data-testid={testId}
            checked={value === true}
            disabled={disabled}
            onCheckedChange={(v) => onChange(field.id, v)}
          />
        </div>
      )
    case 'ENUM':
      return (
        <select
          data-testid={testId}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(field.id, e.target.value === '' ? null : e.target.value)}
          disabled={disabled}
          aria-invalid={invalid}
          className={`min-h-11 w-full rounded-xl border bg-white px-3 text-sm ${invalid ? 'border-red-400' : 'border-slate-200'}`}
        >
          <option value="">— Choisir —</option>
          {field.enumValues.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      )
    case 'MULTI_ENUM':
      return (
        <div className="flex flex-wrap gap-2" data-testid={testId}>
          {field.enumValues.map((v) => {
            const active = Array.isArray(value) && value.includes(v)
            return (
              <button
                key={v}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => {
                  const current = Array.isArray(value) ? value : []
                  const next = active ? current.filter((x) => x !== v) : [...current, v]
                  onChange(field.id, next.length === 0 ? null : next)
                }}
                className={`min-h-9 rounded-full px-3 text-xs font-semibold transition-colors ${
                  active ? 'bg-[#0B5FFF] text-white' : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                }`}
              >
                {v}
              </button>
            )
          })}
        </div>
      )
    case 'FILE':
      return (
        <Input
          data-testid={testId}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(field.id, e.target.value === '' ? null : e.target.value)}
          disabled={disabled}
          aria-invalid={invalid}
          placeholder="ID document (upload via Documents)"
          className={`min-h-11 rounded-xl font-mono text-xs ${invalid ? 'border-red-400' : ''}`}
        />
      )
    default: // STRING
      return (
        <Input
          data-testid={testId}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(field.id, e.target.value)}
          maxLength={500}
          disabled={disabled}
          aria-invalid={invalid}
          className={`min-h-11 rounded-xl ${invalid ? 'border-red-400' : ''}`}
        />
      )
  }
}
