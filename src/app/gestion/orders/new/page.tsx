'use client'

/**
 * /gestion/orders/new — création commande (manuelle ou depuis devis accepté ?quoteId=).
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

interface ClientOption { id: string; name: string; email?: string | null; phone?: string | null }

function NewOrderInner() {
  const router = useRouter()
  const sp = useSearchParams()
  const quoteId = sp.get('quoteId')
  const [step, setStep] = useState(1)
  const [clientId, setClientId] = useState<string | null>(null)
  const [clientName, setClientName] = useState('')
  const [clientQuery, setClientQuery] = useState('')
  const [clients, setClients] = useState<ClientOption[]>([])
  const [quoteSource, setQuoteSource] = useState<{ number: string; clientId: string } | null>(null)

  const [lines, setLines] = useState<QuoteLineInput[]>([{ description: '', quantity: 1, unitPrice: 0 }])
  const [discount, setDiscount] = useState(0)
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FIXED'>('PERCENT')
  const [taxRate, setTaxRate] = useState(0)
  const [currency, setCurrency] = useState<'USD' | 'CDF'>('USD')
  const [exchangeRate, setExchangeRate] = useState<number | null>(null)
  const [notesInternal, setNotesInternal] = useState('')
  const [notesPublic, setNotesPublic] = useState('')
  const [saving, setSaving] = useState(false)

  // Pré-remplissage depuis un devis accepté
  useEffect(() => {
    if (!quoteId) return
    api<{ quote: { number: string; status: string; clientId: string; currency: string; exchangeRate: number | null; discount: number; discountType: string | null; taxRate: number; notesInternal: string | null; notesPublic: string | null; client: { name: string }; lines: { description: string; quantity: number; unitPrice: number }[] } }>(`/api/gestion/quotes/${quoteId}`)
      .then((r) => {
        const q = r.quote
        if (q.status !== 'ACCEPTED') {
          toast.error('Seul un devis ACCEPTED peut pré-remplir une commande')
          return
        }
        setQuoteSource({ number: q.number, clientId: q.clientId })
        setClientId(q.clientId)
        setClientName(q.client.name)
        setLines(q.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice })))
        setDiscount(q.discount)
        setDiscountType((q.discountType as 'PERCENT' | 'FIXED') ?? 'PERCENT')
        setTaxRate(q.taxRate)
        setCurrency((q.currency as 'USD' | 'CDF') ?? 'USD')
        setExchangeRate(q.exchangeRate)
        setNotesInternal(q.notesInternal ?? '')
        setNotesPublic(q.notesPublic ?? '')
      })
      .catch((e: Error) => toast.error(apiErrorMessage(e.message)))
  }, [quoteId])

  useEffect(() => {
    const t = setTimeout(() => {
      if (clientQuery.trim().length < 2) { setClients([]); return }
      fetch(`/api/gestion/clients?search=${encodeURIComponent(clientQuery.trim())}&limit=10`)
        .then((r) => r.json())
        .then((d: { items?: ClientOption[] }) => setClients(d.items ?? []))
        .catch(() => setClients([]))
    }, 300)
    return () => clearTimeout(t)
  }, [clientQuery])

  const totals = useMemo(() => computeTotalsDisplay(lines, discount, discountType, taxRate), [lines, discount, discountType, taxRate])
  const canStep3 = !!clientId && lines.length > 0 && lines.every((l) => l.description.trim() && l.quantity > 0) && totals.total > 0
  const needsRate = currency === 'CDF' && (!exchangeRate || exchangeRate <= 0)

  async function submit() {
    if (!clientId) return
    setSaving(true)
    try {
      const r = await api<{ order: { id: string; number: string } }>('/api/gestion/orders', {
        method: 'POST',
        body: JSON.stringify({
          clientId,
          quoteId: quoteId ?? undefined,
          lines: lines.map((l) => ({ description: l.description.trim(), quantity: round2(l.quantity), unitPrice: round2(l.unitPrice) })),
          discount: discount > 0 ? discount : undefined,
          discountType: discount > 0 ? discountType : undefined,
          taxRate: taxRate > 0 ? taxRate : undefined,
          currency,
          exchangeRate: currency === 'CDF' ? exchangeRate : undefined,
          notesInternal: notesInternal || undefined,
          notesPublic: notesPublic || undefined,
        }),
      })
      toast.success(`Commande ${r.order.number} créée (PENDING)`)
      router.push(`/gestion/orders/${r.order.id}`)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <AppHeader title={quoteId ? 'Commande depuis devis' : 'Nouvelle commande'} backHref="/gestion/orders" />
      {quoteSource && (
        <p className="mx-auto w-full max-w-lg px-4 pt-2 lg:max-w-2xl text-xs text-slate-500">Pré-rempli depuis le devis <span className="font-mono text-navy-500">{quoteSource.number}</span> — le devis reste intact.</p>
      )}
      <main className="mx-auto w-full max-w-lg px-4 pt-4 lg:max-w-2xl">
        {step === 1 && (
          <section data-hpp-wizard-step="1">
            {clientId && clientName ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs uppercase text-slate-400">Client sélectionné</p>
                <p className="text-lg font-semibold">{clientName}</p>
                {!quoteSource && (
                  <button onClick={() => { setClientId(null); setClientName('') }} className="mt-2 text-sm text-navy-500 underline">Changer de client</button>
                )}
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input value={clientQuery} onChange={(e) => setClientQuery(e.target.value)} placeholder="Rechercher un client…" className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-navy-500 focus:outline-none" aria-label="Rechercher un client" />
                </div>
                <ul className="mt-3 space-y-2">
                  {clients.map((c) => (
                    <li key={c.id}>
                      <button onClick={() => { setClientId(c.id); setClientName(c.name) }} className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left active:bg-slate-50">
                        <p className="font-medium">{c.name}</p>
                        <p className="text-xs text-slate-500">{c.email ?? c.phone ?? ''}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Button className="mt-4 w-full bg-navy-500 text-white" disabled={!clientId} onClick={() => setStep(2)}>
              Continuer <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </section>
        )}

        {step === 2 && (
          <section data-hpp-wizard-step="2">
            <QuoteLineEditor lines={lines} onChange={setLines} currency={currency} />
            <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-slate-500">
                  Remise
                  <input type="number" min={0} value={discount || ''} onChange={(e) => setDiscount(Number(e.target.value) || 0)} className="mt-1 w-full rounded-xl border border-slate-200 py-2 text-sm focus:border-navy-500 focus:outline-none" placeholder="0" />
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
                  <input type="number" min={0} max={100} value={taxRate || ''} onChange={(e) => setTaxRate(Number(e.target.value) || 0)} className="mt-1 w-full rounded-xl border border-slate-200 py-2 text-sm focus:border-navy-500 focus:outline-none" placeholder="0" />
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
                  <input type="number" min={1} value={exchangeRate ?? ''} onChange={(e) => setExchangeRate(Number(e.target.value) || null)} className="mt-1 w-full rounded-xl border border-slate-200 py-2 text-sm focus:border-navy-500 focus:outline-none" placeholder="ex : 2500" />
                </label>
              )}
            </div>
            <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <label className="block text-xs text-slate-500">
                Notes internes (staff)
                <textarea value={notesInternal} onChange={(e) => setNotesInternal(e.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-slate-200 p-2 text-sm focus:border-navy-500 focus:outline-none" />
              </label>
              <label className="block text-xs text-slate-500">
                Notes publiques
                <textarea value={notesPublic} onChange={(e) => setNotesPublic(e.target.value)} rows={2} className="mt-1 w-full rounded-xl border border-slate-200 p-2 text-sm focus:border-navy-500 focus:outline-none" />
              </label>
            </div>
            <div className="mt-4">
              <TotalSummary subtotal={totals.subtotal} discount={discount} discountType={discountType} taxRate={taxRate} taxAmount={totals.taxAmount} total={totals.total} currency={currency} exchangeRate={currency === 'CDF' ? (exchangeRate ?? undefined) : undefined} />
            </div>
            <div className="mt-4 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setStep(1)}><ChevronLeft className="mr-1 h-4 w-4" /> Retour</Button>
              <Button className="flex-1 bg-navy-500 text-white" disabled={!canStep3 || needsRate} onClick={() => setStep(3)}>Récapitulatif</Button>
            </div>
            {needsRate && <p className="mt-2 text-xs text-red-500">Le taux de change est obligatoire en CDF.</p>}
          </section>
        )}

        {step === 3 && (
          <section data-hpp-wizard-step="3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs uppercase text-slate-400">Client</p>
              <p className="font-semibold">{clientName}</p>
              {quoteSource && <p className="mt-2 text-xs text-slate-500">Source : devis <span className="font-mono">{quoteSource.number}</span></p>}
            </div>
            <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4" data-hpp-order-lines>
              {lines.map((l, i) => (
                <div key={i} className="flex justify-between border-b border-slate-100 py-1.5 text-sm last:border-0">
                  <span className="text-slate-700">{l.description} × {l.quantity}</span>
                  <span className="font-medium">{fmtMoney(round2(l.quantity * l.unitPrice), currency)}</span>
                </div>
              ))}
            </div>
            <div className="mt-3">
              <TotalSummary subtotal={totals.subtotal} discount={discount} discountType={discountType} taxRate={taxRate} taxAmount={totals.taxAmount} total={totals.total} currency={currency} exchangeRate={currency === 'CDF' ? (exchangeRate ?? undefined) : undefined} />
            </div>
            <div className="mt-4 space-y-2">
              <Button className="w-full bg-navy-500 text-white" disabled={saving || needsRate} onClick={submit} data-hpp-create-order>
                <Check className="mr-1 h-4 w-4" /> {saving ? 'Traitement…' : 'Créer la commande (PENDING)'}
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => router.push('/gestion/orders')} disabled={saving}>Annuler</Button>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}


export default function NewOrderPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50"><AppHeader title="Chargement…" /></div>}>
      <NewOrderInner />
    </Suspense>
  )
}
