'use client'

/**
 * Phase 8C (D-P8C-4) — couche Welcome Back montée dans les layouts PORTAIL et GESTION.
 * Lazy-load : toast + ResumeCard en dynamic import (chunks séparés, bundle ≤ 200 KB gzip).
 * Aucune donnée PII en localStorage — uniquement lastPage/lastAction/timestamp/dismissedAt.
 */
import dynamic from 'next/dynamic'
import { useWelcomeBack } from '@/hooks/use-welcome-back'

const WelcomeBackToast = dynamic(() => import('@/components/hpp/welcome-back/welcome-back-toast'), { ssr: false })
const ResumeCard = dynamic(() => import('@/components/hpp/welcome-back/resume-card'), { ssr: false })

export function WelcomeBackLayer({ scope }: { scope: 'PORTAIL' | 'GESTION' }) {
  const { welcome, dismiss } = useWelcomeBack()
  if (!welcome) return null
  return (
    <>
      <WelcomeBackToast mode={welcome.mode} lastAction={welcome.entry.lastAction} scope={scope} onDismiss={dismiss} />
      <ResumeCard lastPage={welcome.entry.lastPage} lastAction={welcome.entry.lastAction} onDismiss={dismiss} />
    </>
  )
}
