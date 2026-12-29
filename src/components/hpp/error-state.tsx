'use client'

import { AlertTriangle, Home, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HPPLogo } from '@/components/hpp/logo'

/**
 * ErrorState — garde-fou visuelle Phase 8J (§8).
 * Utilisée par app/error.tsx, gestion/error.tsx, portail/error.tsx.
 */
export function ErrorState({
  title = 'Une erreur est survenue',
  description = 'Un problème technique est survenu. Vos données sont conservées — réessayez dans un instant.',
  homeHref = '/',
  homeLabel = 'Retour accueil',
  reset,
}: {
  title?: string
  description?: string
  homeHref?: string
  homeLabel?: string
  reset?: () => void
}) {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-16 text-center">
      <div className="rounded-2xl bg-white p-2 shadow-elevation-1">
        <HPPLogo variant="mark" size={44} />
      </div>
      <div className="mt-5 rounded-2xl bg-red-500/10 p-3">
        <AlertTriangle className="h-6 w-6 text-red-600" strokeWidth={1.75} aria-hidden="true" />
      </div>
      <h1 className="mt-4 text-2xl font-bold tracking-tight text-gray-900">{title}</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-gray-500">{description}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        {reset && (
          <Button onClick={reset}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Réessayer
          </Button>
        )}
        <Button variant="outline" asChild>
          <a href={homeHref}>
            <Home className="h-4 w-4" aria-hidden="true" />
            {homeLabel}
          </a>
        </Button>
      </div>
    </main>
  )
}
