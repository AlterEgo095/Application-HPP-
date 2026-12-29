'use client'

import { useEffect } from 'react'
import { ErrorState } from '@/components/hpp/error-state'

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[8J] erreur page', error)
  }, [error])

  return <ErrorState reset={reset} />
}
