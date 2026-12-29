'use client'

/** Sheet Import CSV clients (Phase 2 §3.1) — chargé en lazy depuis la liste. */
import { useState } from 'react'
import { Upload } from 'lucide-react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { api } from '@/lib/hpp-client'

interface ImportPreview {
  preview: { nom: string; email: string; phone: string }[]
  totalValid: number
  totalSkipped: number
  warnings: string[]
}

export default function ClientsImportSheet({
  open,
  onOpenChange,
  onImported,
  onError,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onImported: (imported: number, skipped: number) => void
  onError: (msg: string) => void
}) {
  const [csvText, setCsvText] = useState<string | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [importing, setImporting] = useState(false)

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async () => {
      const text = String(reader.result ?? '')
      try {
        const d = await api<ImportPreview>('/api/gestion/clients/import', { method: 'POST', body: JSON.stringify({ csv: text, confirm: false }) })
        setCsvText(text)
        setPreview(d)
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Erreur')
      }
    }
    reader.readAsText(file)
  }

  async function confirm() {
    if (!csvText) return
    setImporting(true)
    try {
      const d = await api<{ imported: number; skipped: number }>('/api/gestion/clients/import', { method: 'POST', body: JSON.stringify({ csv: csvText, confirm: true }) })
      onImported(d.imported, d.skipped)
      onOpenChange(false)
      setCsvText(null)
      setPreview(null)
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Erreur')
    } finally {
      setImporting(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Importer CSV">
      <div className="space-y-3 pb-2">
        <p className="text-sm text-slate-600">
          Format attendu : colonnes <code className="rounded bg-slate-100 px-1">nom, email, phone</code> (header obligatoire).
          Import transactionnel tout-ou-rien, doublons email ignorés.
        </p>
        <input type="file" accept=".csv,text/csv" onChange={onFile} className="text-sm" aria-label="Fichier CSV" />
        {preview && (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Aperçu ({preview.totalValid} valides, {preview.totalSkipped} ignorés)
            </p>
            <ul className="space-y-1">
              {preview.preview.map((r, i) => (
                <li key={i} className="rounded-lg bg-slate-50 p-2 text-xs text-slate-700">
                  {r.nom} — {r.email || '—'} — {r.phone || '—'}
                </li>
              ))}
            </ul>
            {preview.warnings.length > 0 && (
              <ul className="space-y-0.5 text-xs text-amber-700">
                {preview.warnings.slice(0, 3).map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            )}
            <button type="button" onClick={confirm} disabled={importing || preview.totalValid === 0} className="w-full rounded-xl bg-[#0B5FFF] py-3 text-sm font-bold text-white disabled:opacity-60">
              {importing ? 'Import…' : `Importer ${preview.totalValid} client(s)`}
            </button>
          </div>
        )}
        <p className="flex items-center gap-1.5 text-[10px] text-slate-400"><Upload className="h-3 w-3" /> CSV transactionnel — audit CLIENT_IMPORT</p>
      </div>
    </BottomSheet>
  )
}
