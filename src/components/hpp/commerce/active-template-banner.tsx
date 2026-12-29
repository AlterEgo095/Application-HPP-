'use client'

/**
 * Phase 8A — Bandeau « Template actif vN » affiché à l'émission (plan §4).
 * Si aucun template ACTIVE pour le docType → ne rend rien (statu quo, fallback historique).
 */
import { useEffect, useState } from 'react'
import { FileCheck2 } from 'lucide-react'

interface ActiveInfo {
  id: string
  name: string
  version: number
}

const cache: { at: number; data: Record<string, ActiveInfo> | null } = { at: 0, data: null }

/** Lit la map des templates actifs (cache client 30 s — même réponse pour les 2 dialogues). */
async function fetchActiveMap(): Promise<Record<string, ActiveInfo>> {
  if (cache.data && Date.now() - cache.at < 30_000) return cache.data
  const res = await fetch('/api/gestion/templates')
  if (!res.ok) return {}
  const d = (await res.json()) as { active?: Record<string, ActiveInfo> }
  cache.data = d.active ?? {}
  cache.at = Date.now()
  return cache.data
}

export function ActiveTemplateBanner({ docType }: { docType: 'QUOTE' | 'INVOICE' }) {
  const [active, setActive] = useState<ActiveInfo | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchActiveMap()
      .then((m) => { if (!cancelled) setActive(m[docType] ?? null) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [docType])

  if (!active) return null
  return (
    <p className="flex items-center gap-1.5 rounded-lg bg-[#0B5FFF]/10 px-2.5 py-1.5 text-xs font-medium text-[#0B5FFF]" data-testid="active-template-banner">
      <FileCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
      Template actif : {active.name} (v{active.version}) — en-tête et signature appliqués au PDF.
    </p>
  )
}
