'use client'

/**
 * Phase 8D-3 (D-P8D-6=A) — /gestion/assistant : page dédiée à l'assistant IA.
 * AssistantChat lazy-loaded (dynamic ssr:false) — contrainte bundle ≤ 250 KB.
 */
import dynamic from 'next/dynamic'
import { SkeletonList } from '@/components/hpp/empty-state'

const AssistantChat = dynamic(() => import('@/components/hpp/assistant/assistant-chat'), {
  ssr: false,
  loading: () => (
    <div className="pt-4">
      <SkeletonList rows={4} />
    </div>
  ),
})

export default function GestionAssistantPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Assistant IA</h1>
      <AssistantChat />
    </div>
  )
}
