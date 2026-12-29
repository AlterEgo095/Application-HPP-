'use client'

/**
 * QuoteLineEditor (Phase 3) — éditeur de lignes mobile pour devis/factures :
 * description, quantité, PU, total calculé par ligne ; « + Ajouter une ligne » ;
 * suppression avec confirmation double-tap (le 1er tap arme « Confirmer ? »).
 * Calculs via hpp-money (client-safe, mêmes conventions que hpp-currency).
 */
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { formatAmount, round2 } from '@/lib/hpp-money'

export interface QuoteLineInput {
  description: string
  quantity: number
  unitPrice: number
}

const INPUT_CLS = 'w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF]'

export function QuoteLineEditor({
  lines,
  onChange,
  currency,
}: {
  lines: QuoteLineInput[]
  onChange: (lines: QuoteLineInput[]) => void
  currency: string
}) {
  const [armedIndex, setArmedIndex] = useState<number | null>(null)
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  function update(index: number, patch: Partial<QuoteLineInput>) {
    const next = lines.map((l, i) => (i === index ? { ...l, ...patch } : l))
    onChange(next)
  }

  function addLine() {
    onChange([...lines, { description: '', quantity: 1, unitPrice: 0 }])
  }

  function removeLine(index: number) {
    if (armedIndex !== index) {
      setArmedIndex(index)
      if (armTimer.current) clearTimeout(armTimer.current)
      armTimer.current = setTimeout(() => setArmedIndex(null), 3000)
      return
    }
    if (armTimer.current) clearTimeout(armTimer.current)
    setArmedIndex(null)
    onChange(lines.filter((_, i) => i !== index))
  }

  const grandTotal = round2(lines.reduce((s, l) => s + round2((l.quantity || 0) * (l.unitPrice || 0)), 0))

  return (
    <div data-hpp-line-editor className="space-y-2.5">
      {lines.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-center text-sm text-slate-500">
          Aucune ligne — ajoutez au moins une ligne.
        </p>
      )}
      {lines.map((line, i) => (
        <div key={i} data-hpp-line-row className="rounded-2xl border border-slate-200 bg-white p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Ligne {i + 1}</span>
            <button
              type="button"
              onClick={() => removeLine(i)}
              data-hpp-line-delete
              className={`flex min-h-[36px] items-center gap-1 rounded-full px-3 text-xs font-bold active:scale-[0.97] ${
                armedIndex === i ? 'bg-red-600 text-white' : 'border border-red-200 bg-red-50 text-red-700'
              }`}
              aria-label={armedIndex === i ? `Confirmer la suppression de la ligne ${i + 1}` : `Supprimer la ligne ${i + 1}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {armedIndex === i ? 'Confirmer ?' : 'Supprimer'}
            </button>
          </div>
          <input
            value={line.description}
            onChange={(e) => update(i, { description: e.target.value })}
            placeholder="Description (prestation, article…)"
            data-hpp-line-description
            className={`${INPUT_CLS} mb-2`}
          />
          <div className="flex items-end gap-2">
            <label className="flex-1">
              <span className="mb-1 block text-[11px] font-semibold text-slate-500">Quantité</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={line.quantity}
                onChange={(e) => update(i, { quantity: parseFloat(e.target.value) || 0 })}
                data-hpp-line-quantity
                className={INPUT_CLS}
              />
            </label>
            <label className="flex-1">
              <span className="mb-1 block text-[11px] font-semibold text-slate-500">Prix unitaire</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={line.unitPrice}
                onChange={(e) => update(i, { unitPrice: parseFloat(e.target.value) || 0 })}
                data-hpp-line-unit-price
                className={INPUT_CLS}
              />
            </label>
            <div className="w-28 shrink-0 text-right">
              <span className="mb-1 block text-[11px] font-semibold text-slate-500">Total</span>
              <p data-hpp-line-total className="truncate py-2 text-sm font-bold text-slate-900">
                {formatAmount(round2((line.quantity || 0) * (line.unitPrice || 0)), currency)}
              </p>
            </div>
          </div>
        </div>
      ))}

      <button
        type="button"
        onClick={addLine}
        data-hpp-line-add
        className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#0B5FFF] bg-blue-50/60 py-2.5 text-sm font-bold text-[#0B5FFF] active:scale-[0.98]"
      >
        <Plus className="h-4 w-4" /> Ajouter une ligne
      </button>

      {lines.length > 0 && (
        <div className="flex items-center justify-between px-1 pt-1">
          <span className="text-sm font-semibold text-slate-600">Sous-total lignes</span>
          <span data-hpp-lines-subtotal className="text-sm font-bold text-slate-900">{formatAmount(grandTotal, currency)}</span>
        </div>
      )}
    </div>
  )
}
