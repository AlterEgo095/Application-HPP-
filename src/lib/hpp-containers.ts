/**
 * hpp-containers — Phase 8B (D-P8B-1..8) — conteneurs / dépôtage / groupages.
 *
 * NOTE RESTAURATION (INC-8D2-2) : le fichier d'origine 8B a été perdu lors de
 * l'incident FS (cf. PHASE_8D_NOTES.md) — reconstruit pour l'API réellement
 * consommée en l'état du tree : le cron daily (D-P8B-5 auto-archive 7j des
 * groupages CLOSED, soft-delete archivedAt — INC-12 préservé). Le reste de la
 * lib 8B (CRUD conteneurs/groupes/membres) vivait dans les routes
 * /gestion/containers — hors périmètre de restauration 8D (aucune route ni
 * e2e active ne les référence — cf. PHASE_8D_NOTES §écarts).
 *
 * INVARIANTS : soft-delete uniquement (archivedAt) — jamais de hard delete ;
 * aucun statut modifié ici (CLOSED est posé par la transition service) ;
 * cron non-bloquant.
 */
import { db } from '@/lib/db'

export interface AutoArchiveResult {
  archived: number
}

/**
 * D-P8B-5 — auto-archive 7j : tout ContainerGroup CLOSED dont closedAt ≤
 * now-7j et archivedAt IS NULL → archivedAt = now (soft, réversible).
 * Appelé par /api/cron/daily — ne lève pas (retourne 0 en cas d'échec).
 */
export async function autoArchiveClosedGroups(): Promise<AutoArchiveResult> {
  const cutoff = new Date(Date.now() - 7 * 24 * 3600_000)
  const stale = await db.containerGroup.findMany({
    where: { status: 'CLOSED', closedAt: { lte: cutoff }, archivedAt: null },
    select: { id: true },
  })
  if (stale.length === 0) return { archived: 0 }
  const res = await db.containerGroup.updateMany({
    where: { id: { in: stale.map((g) => g.id) } },
    data: { archivedAt: new Date() },
  })
  return { archived: res.count }
}
