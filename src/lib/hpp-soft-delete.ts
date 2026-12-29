/**
 * Soft delete unifié (Phase 2) — jamais de delete physique sur les entités CRM.
 * Client → archivedAt + archivedBy ; ClientNote → archivedAt ; FollowUp → status CANCELLED.
 * Les entités soft-deleted restent visibles dans l'AuditLog (interdits 18).
 */
import { db } from '@/lib/db'

export interface SoftDeleteResult {
  ok: boolean
  id: string
}

/** Archive un client (soft delete). */
export async function softDeleteClient(id: string, userId: string, reason?: string): Promise<SoftDeleteResult> {
  await db.client.update({
    where: { id },
    data: { archivedAt: new Date(), archivedBy: userId },
  })
  if (reason) {
    await db.clientNote.create({
      data: { clientId: id, authorId: userId, type: 'NOTE', content: `Archivé : ${reason}` },
    })
  }
  return { ok: true, id }
}

/** Restaure un client archivé. */
export async function restoreClient(id: string): Promise<SoftDeleteResult> {
  await db.client.update({ where: { id }, data: { archivedAt: null, archivedBy: null } })
  return { ok: true, id }
}

/** Archive une note interne (soft delete). */
export async function softDeleteNote(id: string): Promise<SoftDeleteResult> {
  await db.clientNote.update({ where: { id }, data: { archivedAt: new Date() } })
  return { ok: true, id }
}

/** Annule une tâche (status CANCELLED — pas de delete physique). */
export async function cancelFollowUp(id: string): Promise<SoftDeleteResult> {
  await db.followUp.update({ where: { id }, data: { status: 'CANCELLED' } })
  return { ok: true, id }
}

/** Filtre Prisma standard « non archivé ». */
export const NOT_ARCHIVED = { archivedAt: null } as const
