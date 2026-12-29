/** Tags globaux (Phase 2 §3.7) : GET liste + counts d'utilisation. */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { listGlobalTags, DEFAULT_TAGS } from '@/lib/hpp-tags'

export const dynamic = 'force-dynamic'

export async function GET() {
  const g = await withGestion()
  if (!g.ok) return g.res
  const used = await listGlobalTags()
  // Fusionne les tags par défaut avec les utilisés (count 0 si jamais posés).
  const map = new Map(used.map((t) => [t.tag.toLowerCase(), t]))
  const items = [
    ...DEFAULT_TAGS.map((d) => {
      const hit = map.get(d.tag.toLowerCase())
      return { tag: d.tag, color: hit?.color ?? d.color, count: hit?.count ?? 0, predefined: true }
    }),
    ...used.filter((u) => !DEFAULT_TAGS.some((d) => d.tag.toLowerCase() === u.tag.toLowerCase())).map((u) => ({ ...u, predefined: false })),
  ]
  return NextResponse.json({ items })
}
