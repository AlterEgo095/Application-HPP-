'use client'

/**
 * /gestion/quotes/new — création devis : wizard 3 étapes (client → lignes → récap).
 * Supporte ?clientId= (pré-sélection depuis une fiche client).
 */
import { Suspense } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Check, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { QuoteLineEditor, type QuoteLineInput } from '@/components/hpp/commerce/quote-line-editor'
import { TotalSummary } from '@/components/hpp/commerce/total-summary'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api, fmtMoney } from '@/lib/hpp-client'
import { round2, computeTotalsDisplay } from '@/lib/hpp-money'
import { Button } from '@/components/ui/button'

interface ClientOption {
  id: string
  name: string
  email?: string | null
  phone?: string | null
}

const VALIDITY_OPTIONS = [7, 15, 30, 60, 90] as const

function NewQuoteInner() {
  const router = useRouter()
  const sp = useSearchParams()
  const [step, setStep] = useState(1)
  const [clientId, setClientId] = useState<string | null>(sp.get('clientId'))
  const [clientName, setClientName] = useState<string>('')
  const [clientQuery, setClientQuery] = useState('')
  const [clients, setClients] = useState<ClientOption[]>([])
  const [searching, setSearching] = useState(false)

  const [lines, setLines] = useState<QuoteLineInput[]>([{ description: '', quantity: 1, unitPrice: 0 }])
  const [discount, setDiscount] = useState(0)
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FIXED'>('PERCENT')
  const [taxRate, setTaxRate] = useState(0)
  const [currency, setCurrency] = useState<'USD' | 'CDF'>('USD')
  const [exchangeRate, setExchangeRate] = useState<number | null>(null)
  const [validityDays, setValidityDays] = useState<number>(30)
  const [notesInternal, setNotesInternal] = useState('')
  const [notesPublic, setNotesPublic] = useState('')
  const [saving, setSaving] = useState(false)

  // Client pré-sélectionné via query → charge son nom
  useEffect(() => {
    if (!clientId) return
    fetch(`/api/gestion/clients/${clientId}`)
      .then((r) => r.json())
      .then((d: { client?: { name: string } }) => {
        if (d.client) setClientName(d.client.name)
        else setClientId(null)
      })
      .catch(() => setClientId(null))
  }, [clientId])

  // Recherche clients debounce 300 ms
  useEffect(() => {
    const t = setTimeout(() => {
      if (clientQuery.trim().length < 2) {
        setClients([])
        return
      }
      setSearching(true)
      fetch(`/api/gestion/clients?search=${encodeURIComponent(clientQuery.trim())}&limit=10`)
        .then((r) => r.json())
        .then((d: { items?: ClientOption[] }) => setClients(d.items ?? []))
        .catch(() => setClients([]))
        .finally(() => setSearching(false))
    }, 300)
    return () => clearTimeout(t)
  }, [clientQuery])

  const totals = useMemo(
    () => computeTotalsDisplay(lines, discount, discountType, taxRate),
    [lines, discount, discountType, taxRate],
  )

  const canStep2 = !!clientId
  const canStep3 = lines.length > 0 && lines.every((l) => l.description.trim().length > 0 && l.quantity > 0 && l.unitPrice >= 0) && totals.total > 0
  const needsRate = currency === 'CDF' && (!exchangeRate || exchangeRate <= 0)

  async function submit(send: boolean) {
    if (!clientId) return
    setSaving(true)
    try {
      const created = await api<{ quote: { id: string; number: string } }>('/api/gestion/quotes', {
        method: 'POST',
        body: JSON.stringify({
          clientId,
          lines: lines.map((l) => ({ description: l.description.trim(), quantity: round2(l.quantity), unitPrice: round2(l.unitPrice) })),
          discount: discount > 0 ? discount : undefined,
          discountType: discount > 0 ? discountType : undefined,
          taxRate: taxRate > 0 ? taxRate : undefined,
          currency,
          exchangeRate: currency === 'CDF' ? exchangeRate : undefined,
          validityDays,
          notesInternal: notesInternal || undefined,
          notesPublic: notesPublic || undefined,
        }),
      })
      if (send) {
        await api(`/api/gestion/quotes/${created.quote.id}/send`, { method: 'POST' })
        toast.success(`Devis ${created.quote.number} envoyé — PDF figé`)
      } else {
        toast.success(`Brouillon ${created.quote.number} enregistré`)
      }
      router.push(`/gestion/quotes/${created.quote.id}`)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <AppHeader title="Nouveau devis" backHref="/gestion/quotes" />
      <div className="mx-auto flex w-full max-w-lg items-center justify-center gap-2 px-4 pt-4 lg:max-w-2xl">
        {[1, 2, 3].map((s) => (
          <div key={s} className={`h-1.5 flex-1 rounded-full transition-colors ${s <= step ? 'bg-navy-500' : 'bg-slate-200'}`} />
        ))}
      </div>

      <main className="mx-auto w-full max-w-lg px-4 pt-4 lg:max-w-2xl">
        {/* ÉTAPE 1 — Client */}
        {step === 1 && (
          <section data-hpp-wizard-step="1">
            {clientId && clientName ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs uppercase text-slate-400">Client sélectionné</p>
                <p className="text-lg font-semibold text-slate-900" data-hpp-selected-client>{clientName}</p>
                <button onClick={() => { setClientId(null); setClientName('') }} className="mt-2 text-sm text-navy-500 underline">
                  Changer de client
                </button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={clientQuery}
                    onChange={(e) => setClientQuery(e.target.value)}
                    placeholder="Nom, email ou téléphone du client…"
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-navy-500 focus:outline-none"
                    aria-label="Rechercher un client"
                  />
                </div>
                {searching && <p className="mt-2 text-xs text-slate-400">Recherche…</p>}
                <ul className="mt-3 space-y-2">
                  {clients.map((c) => (
                    <li key={c.id}>
                      <button
                        onClick={() => { setClientId(c.id); setClientName(c.name) }}
                        className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left active:bg-slate-50"
                      >
                        <p className="font-medium text-slate-900">{c.name}</p>
                        <p className="text-xs text-slate-500">{c.email ?? c.phone ?? ''}</p>
                      </button>
                    </li>
                  ))}
                  {clientQuery.trim().length >= 2 && !searching && clients.length === 0 && (
                    <li className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-sm text-slate-500">
                      Aucun client trouvé. Créez-le depuis l&apos;onglet Clients.
                    </li>
                  )}
                </ul>
              </>
            )}
            <Button className="mt-4 w-full bg-navy-500 text-white" disabled={!canStep2} onClick={() => setStep(2)}>
              Continuer <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </section>
        )}

        {/* ÉTAPE 2 — Lignes */}
        {step === 2 && (
          <section data-hpp-wizard-step="2">
            <QuoteLineEditor lines={lines} onChange={setLines} currency={currency} />
            <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-slate-500">
                  Remise
                  <input
                    type="number"
                    min={0}
                    value={discount || ''}
                    onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-xl border border-slate-200 py-2 text-sm focus:border-navy-500 focus:outline-none"
                    placeholder="0"
                  />
                </label>
                <label className="text-xs text-slate-500">
                  Type de remise
                  <select value={discountType} onChange={(e) => setDiscountType(e.target.value as 'PERCENT' | 'FIXED')} className="mt-1 w-full rounded-xl border border-slate-200 py-2 text-sm focus:border-navy-500 focus:outline-none">
                    <option value="PERCENT">%</option>
                    <option value="FIXED">Montant</option>
                  </select>
                </label>
                <label className="text-xs text-slate-500">
                  TVA %
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={taxRate || ''}
                    onChange={(e) => setTaxRate(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-xl border border-slate-200 py-2 text-sm focus:border-navy-500 focus:outline-none"
                    placeholder="0"
                  />
                </label>
                <label className="text-xs text-slate-500">
                  Devise
                  <select value={currency} onChange={(e) => setCurrency(e.target.value as 'USD' | 'CDF')} className="mt-1 w-full rounded-xl border border-slate-200 py-2 text-sm focus:border-navy-500 focus:outline-none">
                    <option value="USD">USD</option>
                    <option value="CDF">CDF</option>
                  </select>
                </label>
              </div>
              {currency === 'CDF' && (
                <label className="block text-xs text-slate-500">
                  Taux de change (1 USD = X CDF) — obligatoire
                  <input
                    type="number"
                    min={1}
                    value={exchangeRate ?? ''}
                    onChange={(e) => setExchangeRate(Number(e.target.value) || null)}
                    className="mt-1 w-full rounded-xl border border-slate-200 py-2 text-sm focus:border-navy-500 focus:outline-none"
                    placeholder="ex : 2500"
                    data-hpp-exchange-rate
                  />
                </label>
              )}
              <div>
                <p className="mb-2 text-xs text-slate-500">Validité</p>
                <div className="flex flex-wrap gap-2">
                  {VALIDITY_OPTIONS.map((d) => (
                    <button
                      key={d}
                      onClick={() => setValidityDays(d)}
                      className={`rounded-full border px-3 py-1.5 text-sm ${validityDays === d ? 'border-navy-500 bg-navy-500 text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                    >
                      {d} j
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <label className="block text-xs text-slate-500">
                Notes internes (staff)
                <textarea value={notesInternal} onChange={(e) => setNotesInternal(e.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-slate-200 p-2 text-sm focus:border-navy-500 focus:outline-none" />
              </label>
              <label className="block text-xs text-slate-500">
                Notes publiques (visibles sur le PDF)
                <textarea value={notesPublic} onChange={(e) => setNotesPublic(e.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-slate-200 p-2 text-sm focus:border-navy-500 focus:outline-none" />
              </label>
            </div>
            <div className="mt-4">
              <TotalSummary
                subtotal={totals.subtotal}
                discount={discount}
                discountType={discountType}
                taxRate={taxRate}
                taxAmount={totals.taxAmount}
                total={totals.total}
                currency={currency}
                exchangeRate={currency === 'CDF' ? (exchangeRate ?? undefined) : undefined}
              />
            </div>
            <div className="mt-4 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setStep(1)}>
                <ChevronLeft className="mr-1 h-4 w-4" /> Retour
              </Button>
              <Button className="flex-1 bg-navy-500 text-white" disabled={!canStep3 || needsRate} onClick={() => setStep(3)}>
                Récapitulatif <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
            {needsRate && <p className="mt-2 text-xs text-red-500">Le taux de change est obligatoire en CDF.</p>}
          </section>
        )}

        {/* ÉTAPE 3 — Récapitulatif */}
        {step === 3 && clientId && (
          <section data-hpp-wizard-step="3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase text-slate-400">Client</p>
              <p className="font-semibold text-slate-900">{clientName}</p>
              <p className="mt-3 text-xs uppercase text-slate-400">Validité</p>
              <p className="text-sm">{validityDays} jours</p>
              {notesPublic && (
                <>
                  <p className="mt-3 text-xs uppercase text-slate-400">Notes publiques</p>
                  <p className="text-sm text-slate-700">{notesPublic}</p>
                </>
              )}
            </div>
            <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4" data-hpp-quote-lines>
              {lines.map((l, i) => (
                <div key={i} className="flex justify-between border-b border-slate-100 py-1.5 text-sm last:border-0">
                  <span className="text-slate-700">{l.description} × {l.quantity}</span>
                  <span className="font-medium">{fmtMoney(round2(l.quantity * l.unitPrice), currency)}</span>
                </div>
              ))}
            </div>
            <div className="mt-3">
              <TotalSummary
                subtotal={totals.subtotal}
                discount={discount}
                discountType={discountType}
                taxRate={taxRate}
                taxAmount={totals.taxAmount}
                total={totals.total}
                currency={currency}
                exchangeRate={currency === 'CDF' ? (exchangeRate ?? undefined) : undefined}
              />
            </div>
            <div className="mt-4 space-y-2">
              <Button variant="outline" className="w-full" disabled={saving} onClick={() => submit(false)} data-hpp-save-draft>
                <Check className="mr-1 h-4 w-4" /> Enregistrer comme brouillon
              </Button>
              <Button className="w-full bg-navy-500 text-white" disabled={saving || needsRate} onClick={() => submit(true)} data-hpp-save-send>
                {saving ? 'Traitement…' : 'Enregistrer et envoyer (PDF figé)'}
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => router.push('/gestion/quotes')} disabled={saving}>
                Annuler
              </Button>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}


export default function NewQuotePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50"><AppHeader title="Chargement…" /></div>}>
      <NewQuoteInner />
    </Suspense>
  )
}
