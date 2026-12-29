'use client'

import { useEffect } from 'react'
import { ErrorState } from '@/components/hpp/error-state'

export default function PortailError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[8J] erreur portail', error)
  }, [error])

  return (
    <ErrorState
      reset={reset}
      homeHref="/portail/home"
      homeLabel="Retour à mon espace"
      description="Votre espace client n'a pas pu s'afficher. Vos données sont conservées — réessayez dans un instant."
    />
  )
}
