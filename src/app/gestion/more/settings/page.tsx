'use client'

/**
 * /gestion/more/settings — Configuration entreprise (Phase 7.5 GAP-ADMIN-3, ADMIN only).
 * 5 catégories (Entreprise / Légal / Paiement / Branding / Système), champs typés,
 * badge "Requis" si vide, validation regex temps réel, save par catégorie (bulk),
 * immuabilité PDFs rappelée pour les champs légaux.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Loader2, Save, Settings2, CheckCircle2 } from 'lucide-react'
import { AppHeader } from '@/components/hpp/app-header'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/hpp-client'
import { toast } from 'sonner'

interface ConfigRow {
  id: string
  key: string
  value: string
  type: 'STRING' | 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'ENUM'
  category: 'COMPANY' | 'LEGAL' | 'PAYMENT' | 'BRANDING' | 'SYSTEM'
  label: string
  description: string | null
  required: boolean
  enumValues: string | null
  validation: string | null
  missing: boolean
}

interface SettingsRes {
  categories: Record<string, ConfigRow[]>
}

const CATEGORY_LABELS: Record<string, string> = {
  COMPANY: 'Entreprise',
  LEGAL: 'Légal',
  PAYMENT: 'Paiement',
  BRANDING: 'Branding',
  SYSTEM: 'Système',
}

const LEGAL_IMMUABLE_NOTE = 'Les factures déjà émises ne sont pas modifiées (immuables). Les nouvelles factures utiliseront ces valeurs.'

export default function GestionSettingsPage() {
  const [data, setData] = useState<SettingsRes | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [regexErrors, setRegexErrors] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    try {
      const d = await api<SettingsRes>('/api/gestion/settings')
      setData(d)
      const values: Record<string, string> = {}
      for (const rows of Object.values(d.categories)) {
        for (const r of rows) values[r.key] = r.value
      }
      setDraft(values)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Accès refusé')
      setData(null)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const missingCount = useMemo(() => {
    if (!data) return 0
    return Object.values(data.categories)
      .flat()
      .filter((r) => r.missing).length
  }, [data])

  function validateRealtime(row: ConfigRow, value: string): string | null {
    if (!row.validation) return null
    try {
      if (value && !new RegExp(row.validation).test(value)) return 'Format invalide'
    } catch {
      return null
    }
    if (row.type === 'NUMBER' && value && !(Number(value) > 0)) return 'Nombre > 0 requis'
    return null
  }

  async function saveCategory(cat: string) {
    const rows = data?.categories[cat] ?? []
    const values: Record<string, string> = {}
    for (const r of rows) {
      if (draft[r.key] !== r.value) values[r.key] = draft[r.key]
    }
    if (Object.keys(values).length === 0) {
      toast('Aucune modification à enregistrer')
      return
    }
    setSaving(cat)
    try {
      const res = await api<{ ok: boolean; updated: string[]; rejected: { key: string; reason: string }[] }>('/api/gestion/settings/bulk', {
        method: 'POST',
        body: JSON.stringify({ values }),
      })
      if (res.rejected.length > 0) {
        const errs: Record<string, string> = {}
        for (const rej of res.rejected) errs[rej.key] = rej.reason
        setRegexErrors((prev) => ({ ...prev, ...errs }))
        toast.error('Certaines valeurs refusées', { description: res.rejected.map((r) => `${r.key}: ${r.reason}`).join(' · ') })
      } else {
        toast('Configuration enregistrée', { description: `${res.updated.length} champ(s) mis à jour — futurs PDFs reflètent ces valeurs.` })
      }
      await load()
    } catch (e) {
      toast.error('Enregistrement impossible', { description: e instanceof Error ? e.message : '' })
    } finally {
      setSaving(null)
    }
  }

  function renderField(row: ConfigRow) {
    const value = draft[row.key] ?? ''
    const err = regexErrors[row.key]
    const rtErr = validateRealtime(row, value)
    const inputCls = 'w-full rounded-xl border bg-white px-3 text-sm'
    return (
      <div key={row.key} className="space-y-1.5 pb-1" data-testid={`settings-field-${row.key}`}>
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={`cfg-${row.key}`} className="text-xs font-semibold text-slate-700">
            {row.label}
          </Label>
          {row.required && row.missing && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700" data-testid={`settings-required-${row.key}`}>
              <AlertTriangle className="h-3 w-3" /> Requis
            </span>
          )}
        </div>
        {row.type === 'TEXT' ? (
          <textarea
            id={`cfg-${row.key}`}
            rows={row.key === 'cgv' ? 5 : 3}
            className={`${inputCls} border-slate-200 py-2`}
            value={value}
            onChange={(e) => setDraft((d) => ({ ...d, [row.key]: e.target.value }))}
          />
        ) : row.type === 'ENUM' ? (
          <select
            id={`cfg-${row.key}`}
            className={`${inputCls} h-11 border-slate-200`}
            value={value}
            onChange={(e) => setDraft((d) => ({ ...d, [row.key]: e.target.value }))}
          >
            {JSON.parse(row.enumValues ?? '[]').map((v: string) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        ) : row.type === 'NUMBER' ? (
          <Input
            id={`cfg-${row.key}`}
            type="number"
            min="0"
            className="h-11 rounded-xl"
            value={value}
            onChange={(e) => setDraft((d) => ({ ...d, [row.key]: e.target.value }))}
          />
        ) : (
          <Input
            id={`cfg-${row.key}`}
            className="h-11 rounded-xl"
            value={value}
            onChange={(e) => setDraft((d) => ({ ...d, [row.key]: e.target.value }))}
          />
        )}
        {row.description && <p className="text-[11px] text-slate-400">{row.description}</p>}
        {(err || rtErr) && <p className="text-[11px] font-semibold text-rose-600">{err ?? rtErr}</p>}
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-4">
        <AppHeader title="Configuration" backHref="/gestion/more" />
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200" data-testid="settings-forbidden">
          <Settings2 className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-700">Accès réservé aux ADMIN</p>
          <p className="mt-1 text-xs text-slate-400">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <AppHeader title="Configuration" backHref="/gestion/more" />

      {data === null && <div className="h-64 animate-pulse rounded-2xl bg-white" />}

      {/* Banner configs requises manquantes (B-7) */}
      {missingCount > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4" data-testid="settings-missing-banner">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-800">
            <AlertTriangle className="h-4 w-4" /> {missingCount} champ(s) requis non configuré(s)
          </p>
          <p className="mt-1 text-xs text-amber-700">
            NIF, RCCM, adresse, numéros de paiement… Saisissez les informations officielles HPP ci-dessous. Les PDFs déjà émis restent immuables.
          </p>
        </div>
      )}
      {missingCount === 0 && data !== null && (
        <div className="flex items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50 p-4" data-testid="settings-complete-banner">
          <CheckCircle2 className="h-4 w-4 text-teal-600" />
          <p className="text-xs font-semibold text-teal-700">Configuration complète — documents conformes.</p>
        </div>
      )}

      {data !== null &&
        Object.entries(data.categories).map(([cat, rows]) => (
          <section key={cat} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-testid={`settings-section-${cat}`}>
            <h2 className="text-sm font-bold text-slate-900">{CATEGORY_LABELS[cat] ?? cat}</h2>
            {cat === 'LEGAL' && (
              <p className="rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-500" data-testid="settings-immutable-note">
                {LEGAL_IMMUABLE_NOTE}
              </p>
            )}
            {rows.map(renderField)}
            <Button
              className="h-11 w-full rounded-xl bg-[#0B5FFF] font-semibold hover:bg-[#0950e0]"
              disabled={saving === cat || rows.some((r) => validateRealtime(r, draft[r.key] ?? ''))}
              data-testid={`settings-save-${cat}`}
              onClick={() => saveCategory(cat)}
            >
              {saving === cat ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Enregistrer ({CATEGORY_LABELS[cat] ?? cat})
            </Button>
          </section>
        ))}
    </div>
  )
}
