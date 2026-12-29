'use client'

/** /portail/home — KPIs personnels + derniers événements. Restylé Phase 8J (§4.4). */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Package, FileText, Wallet, Bell, ArrowRight } from 'lucide-react'
import { api, fmtDateTime } from '@/lib/hpp-client'
import { SkeletonList } from '@/components/hpp/empty-state'
import { StatusPill } from '@/components/hpp/status-pill'
import { HPPLogo } from '@/components/hpp/logo'

interface MeData {
  client: { name: string; email: string }
  kpis: { shipmentsActive: number; quotesToValidate: number; invoicesUnpaid: number; unread: number }
  lastEvents: { number: string; trackingId: string; origin: string; destination: string; status: string; updatedAt: string }[]
}

export default function PortailHome() {
  const [data, setData] = useState<MeData | null>(null)
  const [error, setError] = useState(false)
  const [today, setToday] = useState('')

  useEffect(() => {
    api<MeData>('/api/portail/me').then(setData).catch(() => setError(true))
    setToday(new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()))
  }, [])

  if (error) return <p className="text-sm text-red-600">Erreur de chargement.</p>
  if (!data)
    return (
      <div className="pt-4">
        <SkeletonList rows={3} />
      </div>
    )

  const cards = [
    { label: 'Colis actifs', value: data.kpis.shipmentsActive, icon: Package, href: '/portail/shipments' },
    { label: 'Devis à valider', value: data.kpis.quotesToValidate, icon: FileText, href: '/portail/quotes' },
    { label: 'Factures', value: data.kpis.invoicesUnpaid, icon: Wallet, href: '/portail/invoices' },
    { label: 'Notifications', value: data.kpis.unread, icon: Bell, href: '/portail/notifications' },
  ]

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{today}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-900">Bonjour, {data.client.name}</h1>
        </div>
        <Link
          href="/portail/notifications"
          aria-label="Notifications"
          className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 shadow-elevation-1 transition-colors hover:border-gray-300 hover:text-navy-600"
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {data.kpis.unread > 0 && (
            <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-red-500 px-1 text-center text-[10px] font-bold leading-4 text-white">
              {data.kpis.unread > 9 ? '9+' : data.kpis.unread}
            </span>
          )}
        </Link>
      </header>

      {/* Carte de bienvenue — repère brand navy */}
      <section className="relative overflow-hidden rounded-2xl bg-navy-700 p-5 text-white shadow-elevation-2">
        <div className="hpp-gradient-hero absolute inset-0 opacity-95" aria-hidden="true" />
        <div className="hpp-mesh-world absolute inset-0" aria-hidden="true" />
        <div className="relative flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-blue-200">Espace client HPP</p>
            <h2 className="mt-1 text-lg font-bold leading-snug">Votre cargaison, sous contrôle.</h2>
            <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-blue-100/80">
              Suivi en temps réel de vos expéditions, devis et documents.
            </p>
          </div>
          <div className="rounded-xl bg-white p-1 shadow-elevation-1">
            <HPPLogo variant="mark" size={44} />
          </div>
        </div>
        <div className="relative mt-4 flex gap-2">
          <Link
            href="/portail/shipments"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3.5 text-xs font-semibold text-navy-700 transition-colors hover:bg-gray-100 active:scale-[0.98]"
          >
            <Package className="h-3.5 w-3.5" aria-hidden="true" /> Mes colis
          </Link>
          <Link
            href="/portail/quotes"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/30 bg-white/10 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 active:scale-[0.98]"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Mes devis
          </Link>
        </div>
      </section>

      <section aria-label="Indicateurs" className="grid grid-cols-2 gap-3">
        {cards.map((c) => (
          <Link
            key={c.label}
            href={c.href}
            className="group rounded-xl border border-gray-200 bg-white p-4 shadow-elevation-1 transition-all duration-150 hover:border-gray-300 hover:shadow-elevation-2 active:scale-[0.98]"
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-navy-500/10 text-navy-600">
              <c.icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <p className="hpp-num mt-2 text-2xl font-bold leading-none tracking-tight text-gray-900">{c.value}</p>
            <p className="mt-1 text-[11px] font-medium text-gray-500">{c.label}</p>
          </Link>
        ))}
      </section>

      <section aria-label="Dernières expéditions" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-gray-900">Dernières expéditions</h2>
          <Link href="/portail/shipments" className="inline-flex items-center text-xs font-semibold text-navy-600 hover:text-navy-700">
            Tout voir <ArrowRight className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
        {data.lastEvents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6 text-center text-sm text-gray-500">
            Aucune expédition pour le moment.
          </p>
        ) : (
          data.lastEvents.map((s) => (
            <Link
              key={s.trackingId}
              href={`/portail/shipments/${s.trackingId}`}
              className="block rounded-xl border border-gray-200 bg-white p-4 shadow-elevation-1 transition-all duration-150 hover:border-gray-300 active:scale-[0.99]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold text-gray-900">{s.number}</span>
                <StatusPill status={s.status} />
              </div>
              <p className="mt-1.5 flex items-center gap-1 text-sm text-gray-600">
                {s.origin} <ArrowRight className="inline h-3 w-3 text-gray-400" aria-hidden="true" /> {s.destination}
              </p>
              <p className="mt-1 text-[11px] text-gray-400">{fmtDateTime(s.updatedAt)}</p>
            </Link>
          ))
        )}
      </section>
    </div>
  )
}
