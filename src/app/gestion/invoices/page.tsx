'use client'

/** /gestion/invoices — liste factures staff : émission, VOID, badges paiement, CSV (§3.9). */
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Search, SlidersHorizontal, Receipt, X } from 'lucide-react'
import { toast } from 'sonner'
import { AppHeader } from '@/components/hpp/app-header'
import { EmptyState } from '@/components/hpp/empty-state'
import { InvoiceRow, type InvoiceRowData } from '@/components/hpp/commerce/invoice-row'
import { InvoiceIssueDialog } from '@/components/hpp/commerce/invoice-issue-dialog'
import { InvoiceVoidDialog } from '@/components/hpp/commerce/invoice-void-dialog'
import { useCommerceList } from '@/components/hpp/commerce/use-commerce-list'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'

interface InvoiceItem extends InvoiceRowData {
  draftRef?: string | null
}

export default function InvoicesPage() {
  const router = useRouter()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [issueTarget, setIssueTarget] = useState<InvoiceItem | null>(null)
  const [voidTarget, setVoidTarget] = useState<InvoiceItem | null>(null)
  const [busy, setBusy] = useState(false)
  const list = useCommerceList<InvoiceItem>('/api/gestion/invoices')

  const filtersActive = useMemo(
    () => Object.values(list.filters).some((v) => v !== undefined && v !== '' && v !== 'ALL'),
    [list.filters],
  )

  async function doIssue(inv: InvoiceItem) {
    setBusy(true)
    try {
      const r = await api<{ invoice: { number: string | null } }>(`/api/gestion/invoices/${inv.id}/issue`, { method: 'POST' })
      toast.success(`Facture émise : ${r.invoice.number} — PDF figé`)
      setIssueTarget(null)
      list.refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function doVoid(reason: string) {
    if (!voidTarget) return
    setBusy(true)
    try {
      await api(`/api/gestion/invoices/${voidTarget.id}/void`, { method: 'POST', body: JSON.stringify({ reason }) })
      toast.success('Facture annulée (VOID) — numéro conservé')
      setVoidTarget(null)
      list.refresh()
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }

  function exportCsv() {
    const q = new URLSearchParams()
    if (list.filters.status && list.filters.status !== 'ALL') q.set('status', list.filters.status)
    if (list.filters.year) q.set('year', list.filters.year)
    window.open(`/api/gestion/invoices/export${q.size ? `?${q}` : ''}`, '_blank')
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      <AppHeader title="Factures" backHref="/gestion/more" />
      <div className="mx-auto max-w-lg px-4 pt-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={list.search}
              onChange={(e) => list.setSearch(e.target.value)}
              placeholder="Référence, client…"
              aria-label="Rechercher une facture"
              data-hpp-invoices-search
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-[#0B5FFF] focus:outline-none"
            />
          </div>
          <button
            onClick={() => setSheetOpen(true)}
            aria-label="Filtres"
            className={`rounded-xl border p-2.5 ${filtersActive ? 'border-[#0B5FFF] bg-[#0B5FFF]/10 text-[#0B5FFF]' : 'border-slate-200 bg-white text-slate-600'}`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500" data-hpp-invoices-total>{list.total} factures</p>
      </div>

      <main className="mx-auto max-w-lg px-4 pt-3" data-hpp-invoices-list>
        {list.loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-200/70" />)}
          </div>
        ) : list.error ? (
          <EmptyState icon={Receipt} title="Erreur de chargement" description={list.error} />
        ) : list.items.length === 0 ? (
          <EmptyState icon={Receipt} title="Aucune facture" description="Créez une facture depuis une commande ou manuellement" />
        ) : (
          <ul className="space-y-2">
            {list.items.map((inv) => (
              <li key={inv.id}>
                <InvoiceRow
                  invoice={inv}
                  onOpen={() => router.push(`/gestion/invoices/${inv.id}`)}
                />
                {(inv.status === 'DRAFT' || inv.status === 'ISSUED') && (
                  <div className="mt-1 flex justify-end gap-2 px-1">
                    {inv.status === 'DRAFT' && (
                      <Button size="sm" className="h-8 bg-[#0B5FFF] text-xs text-white" onClick={() => setIssueTarget(inv)} data-hpp-invoice-issue-btn>
                        Émettre
                      </Button>
                    )}
                    {inv.status === 'ISSUED' && (
                      <Button size="sm" variant="outline" className="h-8 text-xs text-red-600" onClick={() => setVoidTarget(inv)} data-hpp-invoice-void-btn>
                        Annuler (VOID)
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {list.hasMore && (
          <div className="mt-3 flex justify-center">
            <Button variant="outline" onClick={list.loadMore} disabled={list.loadingMore}>{list.loadingMore ? 'Chargement…' : 'Charger plus'}</Button>
          </div>
        )}
      </main>

      {/* Note : pas de suppression — VOID uniquement (§3.9) */}
      <Link
        href="/gestion/orders"
        aria-label="Facturer depuis une commande"
        className="fixed bottom-20 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#0B5FFF] text-white shadow-lg active:scale-95 transition-transform"
        title="Créer une facture depuis une commande"
      >
        <Plus className="h-6 w-6" />
      </Link>

      {sheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40" onClick={() => setSheetOpen(false)} role="dialog" aria-label="Filtres factures">
          <div className="mx-auto w-full max-w-lg rounded-t-3xl bg-white p-5 pb-8" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Filtres & tri</h3>
              <Button variant="ghost" size="sm" onClick={() => setSheetOpen(false)} aria-label="Fermer"><X className="h-4 w-4" /></Button>
            </div>
            <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Statut</p>
            <div className="flex flex-wrap gap-2">
              {['ALL', 'DRAFT', 'ISSUED', 'VOID'].map((s) => (
                <button
                  key={s}
                  onClick={() => list.setFilters({ status: s })}
                  className={`rounded-full border px-3 py-1.5 text-sm ${((list.filters.status ?? 'ALL') === s) ? 'border-[#0B5FFF] bg-[#0B5FFF] text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {s === 'ALL' ? 'Tous' : s}
                </button>
              ))}
            </div>
            <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Année d&apos;émission</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => list.setFilters({ year: undefined })} className={`rounded-full border px-3 py-1.5 text-sm ${!list.filters.year ? 'border-[#0B5FFF] bg-[#0B5FFF] text-white' : 'border-slate-200 bg-white text-slate-600'}`}>Toutes</button>
              {[2026, 2027].map((y) => (
                <button
                  key={y}
                  onClick={() => list.setFilters({ year: String(y) })}
                  className={`rounded-full border px-3 py-1.5 text-sm ${list.filters.year === String(y) ? 'border-[#0B5FFF] bg-[#0B5FFF] text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {y}
                </button>
              ))}
            </div>
            <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Devise</p>
            <div className="flex flex-wrap gap-2">
              {['ALL', 'USD', 'CDF'].map((c) => (
                <button
                  key={c}
                  onClick={() => list.setFilters({ currency: c })}
                  className={`rounded-full border px-4 py-1.5 text-sm ${((list.filters.currency ?? 'ALL') === c) ? 'border-[#0B5FFF] bg-[#0B5FFF] text-white' : 'border-slate-200 bg-white text-slate-600'}`}
                >
                  {c === 'ALL' ? 'Toutes' : c}
                </button>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={exportCsv}>Exporter CSV</Button>
              <Button variant="outline" className="flex-1" onClick={() => { list.resetFilters(); setSheetOpen(false) }}>Réinitialiser</Button>
            </div>
          </div>
        </div>
      )}

      {/* Dialogs d'action */}
      <InvoiceIssueDialog
        open={!!issueTarget}
        onOpenChange={(v) => { if (!v) setIssueTarget(null) }}
        invoiceRef={issueTarget?.number || undefined}
        total={issueTarget?.total}
        currency={issueTarget?.currency}
        onConfirm={() => { if (issueTarget) void doIssue(issueTarget) }}
        loading={busy}
      />
      <InvoiceVoidDialog
        open={!!voidTarget}
        onOpenChange={(v) => { if (!v) setVoidTarget(null) }}
        invoiceRef={voidTarget?.number || undefined}
        onConfirm={doVoid}
        loading={busy}
      />
    </div>
  )
}
