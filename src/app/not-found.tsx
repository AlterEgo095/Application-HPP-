import Link from 'next/link'
import { ArrowLeft, Compass, Home } from 'lucide-react'
import { HPPLogo } from '@/components/hpp/logo'

export const metadata = { title: 'Page introuvable' }

/** 404 custom Phase 8J — logo + message + CTA. */
export default function NotFound() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-gray-50 px-4 py-16 text-center">
      <div className="hpp-gradient-hero absolute inset-0 opacity-[0.04]" aria-hidden="true" />
      <div className="relative rounded-2xl bg-white p-2 shadow-elevation-1">
        <HPPLogo variant="mark" size={56} />
      </div>
      <p className="mt-6 font-mono text-xs font-semibold uppercase tracking-[0.24em] text-red-500">Erreur 404</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-gray-900 sm:text-4xl">
        Page introuvable
      </h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-gray-500">
        La page que vous cherchez n&apos;existe pas ou a été déplacée. Vérifiez le lien, ou revenez à
        l&apos;accueil pour retrouver vos expéditions.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
        <Link
          href="/"
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-500 px-5 text-sm font-semibold text-white shadow-elevation-1 transition-colors hover:bg-navy-600 active:scale-[0.98]"
        >
          <Home className="h-4 w-4" aria-hidden="true" />
          Retour à l&apos;accueil
        </Link>
        <Link
          href="/login"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-300 bg-white px-5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 active:scale-[0.98]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Se connecter
        </Link>
      </div>
      <p className="mt-10 flex items-center gap-1.5 text-xs text-gray-400">
        <Compass className="h-3.5 w-3.5" aria-hidden="true" />
        HPP Import-Export · Global Logistics, Trusted Partners
      </p>
    </main>
  )
}
