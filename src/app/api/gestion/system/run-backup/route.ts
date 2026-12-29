/**
 * Backup forcé (ADMIN) — Phase 7.5 GAP-ADMIN-5.
 * POST /api/gestion/system/run-backup — exécute deploy-vps/backup.sh,
 * retourne le log (ADMIN only, timeout 120 s, échec non bloquant).
 */
import { NextResponse } from 'next/server'
import { withGestion } from '@/lib/hpp-rbac'
import { errorResponse } from '@/lib/hpp-errors'
import { runBackup } from '@/lib/hpp-system'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function POST() {
  const g = await withGestion(['ADMIN'])
  if (!g.ok) return g.res
  try {
    const result = await runBackup()
    return NextResponse.json(result)
  } catch (e) {
    return errorResponse(e)
  }
}
