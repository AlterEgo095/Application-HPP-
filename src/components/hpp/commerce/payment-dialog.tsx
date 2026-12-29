'use client'

/**
 * PaymentDialog (Phase 3) — BottomSheet enregistrement d'un paiement :
 * - facture liée : select des factures ISSUED non payées du client (props invoices)
 * - montant (max = solde dû) ; devise verrouillée = devise de la facture (D-P3-3)
 * - méthode radio 6 choix (M_PESA / ORANGE / AIRTEL / VIREMENT / CASH / AUTRE)
 * - externalRef obligatoire sauf CASH ; date (max = aujourd'hui) ; notes.
 * Validation inline + soumission.
 */
import { useState } from 'react'
import { BottomSheet } from '@/components/hpp/bottom-sheet'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { formatAmount, round2 } from '@/lib/hpp-money'
import { PAYMENT_METHOD_OPTIONS, type PaymentMethod } from './payment-method-badge'

export interface PaymentInvoiceOption {
  id: string
  number: string
  total: number
  amountPaid: number
  currency: string
  dueAt?: string | null
}

export interface PaymentSubmitPayload {
  invoiceId: string
  amount: number
  currency: string
  method: PaymentMethod
  externalRef: string | null
  paidAt: string // 'YYYY-MM-DD'
  notes: string | null
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

const INPUT_CLS = 'w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#0B5FFF] disabled:bg-slate-100 disabled:text-slate-500'

export function PaymentDialog({
  open,
  onOpenChange,
  invoices,
  preselectedInvoiceId,
  onSubmit,
  loading = false,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  invoices: PaymentInvoiceOption[]
  preselectedInvoiceId?: string | null
  onSubmit: (payload: PaymentSubmitPayload) => Promise<void> | void
  loading?: boolean
}) {
  const [invoiceId, setInvoiceId] = useState(preselectedInvoiceId ?? '')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('M_PESA')
  const [externalRef, setExternalRef] = useState('')
  const [paidAt, setPaidAt] = useState(todayISO())
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)

  const busy = loading || submitting
  const selected = invoices.find((i) => i.id === invoiceId) ?? invoices[0] ?? null
  const balance = selected ? round2(selected.total - (selected.amountPaid ?? 0)) : 0
  // Montant par défaut = solde dû de la facture sélectionnée.
  const amountStr = amount.trim() !== '' ? amount : selected ? String(balance) : ''
  const amountNum = parseFloat(amountStr.replace(',', '.'))
  const refRequired = method !== 'CASH'

  function pickInvoice(id: string) {
    setInvoiceId(id)
    const inv = invoices.find((i) => i.id === id)
    setAmount(inv ? String(round2(inv.total - (inv.amountPaid ?? 0))) : '')
    setErrors((prev) => ({ ...prev, invoice: '', amount: '' }))
  }

  async function submit() {
    const errs: Record<string, string> = {}
    if (!selected) errs.invoice = 'Sélectionnez une facture à régler.'
    if (!Number.isFinite(amountNum) || amountNum <= 0) errs.amount = 'Montant requis (supérieur à 0).'
    else if (selected && round2(amountNum) > balance + 0.009) errs.amount = `Montant supérieur au solde dû (${formatAmount(balance, selected.currency)}).`
    if (refRequired && externalRef.trim().length < 1) errs.ref = 'Référence externe obligatoire (sauf espèces).'
    if (!paidAt) errs.date = 'Date du paiement requise.'
    setErrors(errs)
    if (Object.keys(errs).length > 0 || !selected) return

    setSubmitting(true)
    try {
      await onSubmit({
        invoiceId: selected.id,
        amount: round2(amountNum),
        currency: selected.currency,
        method,
        externalRef: externalRef.trim() !== '' ? externalRef.trim() : null,
        paidAt,
        notes: notes.trim() !== '' ? notes.trim() : null,
      })
      onOpenChange(false)
      setAmount('')
      setExternalRef('')
      setNotes('')
      setMethod('M_PESA')
      setPaidAt(todayISO())
      setErrors({})
    } catch (e) {
      setErrors({ general: e instanceof Error ? e.message : 'Erreur lors de l\'enregistrement.' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Enregistrer un paiement" maxHeight="90vh">
      <div data-hpp-payment-dialog className="space-y-3 pb-2">
        {invoices.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-sm text-slate-500">
            Aucune facture émise non payée pour ce client.
          </p>
        ) : (
          <>
            {errors.general && (
              <p className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-700">{errors.general}</p>
            )}

            <label className="block">
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Facture liée</span>
              <select
                value={selected?.id ?? ''}
                onChange={(e) => pickInvoice(e.target.value)}
                data-hpp-payment-invoice
                className={INPUT_CLS}
              >
                {invoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.number} — solde {formatAmount(round2(inv.total - (inv.amountPaid ?? 0)), inv.currency)}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-end gap-2">
              <label className="flex-1">
                <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Montant</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={balance}
                  step="0.01"
                  value={amountStr}
                  onChange={(e) => {
                    setAmount(e.target.value)
                    setErrors((prev) => ({ ...prev, amount: '' }))
                  }}
                  data-hpp-payment-amount
                  aria-invalid={errors.amount ? true : undefined}
                  className={INPUT_CLS}
                />
                {errors.amount ? (
                  <p className="mt-1 text-xs font-semibold text-red-600">{errors.amount}</p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">Solde dû : {formatAmount(balance, selected?.currency ?? 'USD')}</p>
                )}
              </label>
              <label className="w-28 shrink-0">
                <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Devise</span>
                <input value={selected?.currency ?? ''} disabled data-hpp-payment-currency className={INPUT_CLS} aria-label="Devise de la facture (verrouillée)" />
              </label>
            </div>
            <p className="-mt-1.5 text-[11px] text-slate-500">Devise verrouillée sur celle de la facture — aucun paiement converti.</p>

            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Méthode</span>
              <RadioGroup
                value={method}
                onValueChange={(v) => setMethod(v as PaymentMethod)}
                data-hpp-payment-method
                className="grid grid-cols-2 gap-2"
              >
                {PAYMENT_METHOD_OPTIONS.map(({ method: m, label, icon: Icon }) => (
                  <label
                    key={m}
                    className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold ${
                      method === m ? 'border-[#0B5FFF] bg-blue-50 text-[#003087]' : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    <RadioGroupItem value={m} />
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="truncate">{label}</span>
                  </label>
                ))}
              </RadioGroup>
            </div>

            <label className="block">
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">
                Référence externe {refRequired ? '(obligatoire)' : '(optionnelle pour espèces)'}
              </span>
              <input
                value={externalRef}
                onChange={(e) => {
                  setExternalRef(e.target.value)
                  setErrors((prev) => ({ ...prev, ref: '' }))
                }}
                placeholder={refRequired ? 'N° transaction M-Pesa / Orange / virement…' : 'Référence (optionnel)'}
                data-hpp-payment-ref
                aria-invalid={errors.ref ? true : undefined}
                className={INPUT_CLS}
              />
              {errors.ref && <p className="mt-1 text-xs font-semibold text-red-600">{errors.ref}</p>}
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Date du paiement</span>
              <input
                type="date"
                value={paidAt}
                max={todayISO()}
                onChange={(e) => {
                  setPaidAt(e.target.value)
                  setErrors((prev) => ({ ...prev, date: '' }))
                }}
                data-hpp-payment-date
                aria-invalid={errors.date ? true : undefined}
                className={INPUT_CLS}
              />
              {errors.date && <p className="mt-1 text-xs font-semibold text-red-600">{errors.date}</p>}
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Notes (optionnel)</span>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value.slice(0, 1000))}
                rows={2}
                placeholder="Commentaire interne…"
                data-hpp-payment-notes
                className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#0B5FFF]"
              />
            </label>

            <button
              type="button"
              onClick={() => void submit()}
              disabled={busy}
              data-hpp-payment-submit
              className="min-h-[44px] w-full rounded-xl bg-[#0B5FFF] py-3 text-sm font-bold text-white active:scale-[0.98] disabled:opacity-60"
            >
              {busy ? 'Enregistrement…' : `Enregistrer ${selected ? formatAmount(Number.isFinite(amountNum) ? round2(amountNum) : 0, selected.currency) : ''}`.trimEnd()}
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  )
}
