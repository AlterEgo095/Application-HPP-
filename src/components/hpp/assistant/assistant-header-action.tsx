'use client'

/**
 * Phase 8D-3 — sonde RBAC pour l'icône « Assistant IA » dans les en-têtes.
 * GET /api/gestion/assistant/chat : 200 (ADMIN + COMMERCIAL) → bouton bot ;
 * 403 (OPERATIONS) → aucun rendu. Lazy : la sonde ne bloquee jamais l'affiche.
 */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Bot } from 'lucide-react'
import { api } from '@/lib/hpp-client'

export function AssistantHeaderAction() {
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    let alive = true
    api<{ ok: boolean }>('/api/gestion/assistant/chat')
      .then(() => {
        if (alive) setAllowed(true)
      })
      .catch(() => {
        if (alive) setAllowed(false)
      })
    return () => {
      alive = false
    }
  }, [])
  if (!allowed) return null
  return (
    <Link
      href="/gestion/assistant"
      aria-label="Assistant IA"
      data-testid="assistant-header-action"
      className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0B5FFF]/10 text-[#0B5FFF] transition-transform hover:bg-[#0B5FFF]/20 active:scale-95"
    >
      <Bot className="h-5 w-5" aria-hidden />
    </Link>
  )
}
