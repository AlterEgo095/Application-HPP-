/** Journal d'audit (§7.1) : toute action sensible est tracée. */
import { db } from '@/lib/db'

export interface AuditEntry {
  actorId?: string
  actorRole?: string
  action: string
  entity: string
  entityId?: string
  meta?: Record<string, unknown>
  ip?: string
}

export async function writeAuditLog(e: AuditEntry) {
  try {
    await db.auditLog.create({
      data: {
        actorId: e.actorId,
        actorRole: e.actorRole,
        action: e.action,
        entity: e.entity,
        entityId: e.entityId,
        meta: e.meta ? JSON.stringify(e.meta) : undefined,
        ip: e.ip,
      },
    })
  } catch (err) {
    console.error('[audit] échec écriture', err)
  }
}
