'use client'

import { useEffect } from 'react'
import { ErrorState } from '@/components/hpp/error-state'

export default function GestionError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[8J] erreur gestion', error)
  }, [error])

  return (
    <ErrorState
      reset={reset}
      homeHref="/gestion/dashboard"
      homeLabel="Retour au tableau de bord"
      description="Le module de gestion n'a pas pu s'afficher. Vos données sont conservées — réessayez dans un instant."
    />
  )
}
