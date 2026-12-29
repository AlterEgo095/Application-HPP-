'use client'

/**
 * Phase 8F-4 — <CustomFieldsSection /> : section « Champs personnalisés » de la
 * fiche client (D-P8F-5 : UI câblée CLIENT d'abord). Éditable inline, sauvegarde
 * auto debouncée 500ms, erreurs de validation inline, ordre = definition.order.
 * Empty state + lien /gestion/more/custom-fields. RBAC : lecture tout staff ;
 * PATCH valeurs ADMIN + COMMERCIAL (OPERATIONS = lecture seule).
 */
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Loader2, SlidersHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/hpp-client'
import { CustomFieldValueInput, type CustomFieldDefLite } from './custom-field-value-input'

interface ValueItem extends CustomFieldDefLite {
  fieldId: string
  value: unknown
}

interface Props {
  entityType: string
  entityId: string
}

/** RBAC UI : lecture tout staff · saisie ADMIN+COMMERCIAL · lien gestion ADMIN. */
interface RoleInfo {
  canEdit: boolean
  isAdmin: boolean
}

function useStaffRole(): RoleInfo {
  const [role, setRole] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    api<{ role: string }>('/api/gestion/session')
      .then((d) => {
        if (!cancelled) setRole(d.role)
      })
      .catch(() => {
        if (!cancelled) setRole('')
      })
    return () => {
      cancelled = true
    }
  }, [])
  return {
    canEdit: role === 'ADMIN' || role === 'COMMERCIAL',
    isAdmin: role === 'ADMIN',
  }
}

export function CustomFieldsSection({ entityType, entityId }: Props) {
  const { canEdit, isAdmin } = useStaffRole()
  const [items, setItems] = useState<ValueItem[] | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const dirtyRef = useRef<Record<string, unknown>>({})
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const itemsRef = useRef<ValueItem[] | null>(null)

  useEffect(() => {
    // Pattern rule-safe : setState uniquement dans callbacks async
    let cancelled = false
    api<{ items: ValueItem[] }>(`/api/gestion/custom-field-values/${entityType}/${entityId}`)
      .then((d) => {
        if (cancelled) return
        setItems(d.items)
        itemsRef.current = d.items
      })
      .catch(() => {
        if (!cancelled) setItems([]) // échec silencieux — la fiche reste utilisable
      })
    return () => {
      cancelled = true
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [entityType, entityId])

  function handleChange(fieldId: string, value: unknown) {
    if (!itemsRef.current) return
    // update local immédiat (saisie fluide) + queue debouncée
    const next = itemsRef.current.map((it) => (it.fieldId === fieldId ? { ...it, value } : it))
    itemsRef.current = next
    setItems(next)
    setErrors((e) => ({ ...e, [fieldId]: undefined as unknown as string }))
    dirtyRef.current[fieldId] = value
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => void flush(), 500)
  }

  async function flush() {
    if (!canEdit) return
    const values = { ...dirtyRef.current }
    dirtyRef.current = {}
    if (Object.keys(values).length === 0) return
    setSaving(true)
    try {
      const res = await api<{ ok: boolean; applied: number; cleared: number; errors: { fieldId: string; error: string }[] }>(
        `/api/gestion/custom-field-values/${entityType}/${entityId}`,
        { method: 'PATCH', body: JSON.stringify({ values }) },
      )
      if (res.errors.length > 0) {
        const map: Record<string, string> = {}
        for (const err of res.errors) map[err.fieldId] = err.error
        setErrors(map)
      } else if (Object.keys(values).length > 0) {
        setErrors({})
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Sauvegarde impossible')
      // re-queue pour retry
      dirtyRef.current = { ...values, ...dirtyRef.current }
    } finally {
      setSaving(false)
    }
  }

  if (items === null) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="cf-section-loading">
        <div className="flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Champs personnalisés…
        </div>
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="cf-section-empty">
        <p className="text-sm font-semibold text-slate-700">Champs personnalisés</p>
        <p className="mt-1 text-xs text-slate-500">Aucun champ personnalisé configuré.</p>
        {isAdmin && (
          <Link href="/gestion/more/custom-fields" className="mt-2 inline-block text-xs font-bold text-[#0B5FFF] underline">
            Configurer les champs →
          </Link>
        )}
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="cf-section">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <SlidersHorizontal className="h-4 w-4 text-[#0B5FFF]" aria-hidden /> Champs personnalisés
          {saving && <Loader2 className="h-3 w-3 animate-spin text-slate-400" aria-label="Sauvegarde en cours" />}
        </h2>
        {isAdmin && (
          <Link href="/gestion/more/custom-fields" className="text-[10px] font-bold text-[#0B5FFF]">
            Gérer →
          </Link>
        )}
      </div>
      <div className="space-y-3">
        {items.map((field) => (
          <div key={field.fieldId} data-testid={`cf-field-${field.key}`}>
            <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor={`cf-${field.fieldId}`}>
              {field.label}
              {field.required && <span className="ml-1 text-red-500">*</span>}
            </label>
            <CustomFieldValueInput
              field={{
                id: field.fieldId,
                key: field.key,
                label: field.label,
                fieldType: field.fieldType,
                required: field.required,
                enumValues: field.enumValues,
                validation: field.validation,
                description: field.description,
              }}
              value={field.value}
              onChange={handleChange}
              invalid={!!errors[field.fieldId]}
              disabled={!canEdit}
            />
            {errors[field.fieldId] && (
              <p className="mt-1 text-[10px] font-semibold text-red-600" data-testid={`cf-error-${field.key}`}>
                {errors[field.fieldId]}
              </p>
            )}
            {field.description && !errors[field.fieldId] && <p className="mt-0.5 text-[10px] text-slate-400">{field.description}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}
