/**
 * Phase 7.5 GAP-ADMIN-2 — Viewer d'audit global (ADMIN).
 * Liste cursor-based (jamais offset — performant sur grandes tables), filtres
 * combinables (acteur, action, entité, entityId, dates, recherche meta, critique),
 * export CSV (max 10 000 lignes, rate-limité côté route).
 *
 * Actions critiques (highlight rouge UI) : SCOPE_VIOLATION, LOGOUT_GLOBAL,
 * INVOICE_VOIDED, PAYMENT_CANCELLED, STAFF_DEACTIVATED, FORCE_LOGOUT,
 * STAFF_PASSWORD_RESET, ADMIN_PASSWORD_RESET, ADMIN_TOTP_RESET, ADMIN_CREATED,
 * PASSWORD_CHANGE.
 */
import { db } from '@/lib/db'

export const CRITICAL_ACTIONS = [
  'SCOPE_VIOLATION',
  'LOGOUT_GLOBAL',
  'INVOICE_VOIDED',
  'PAYMENT_CANCELLED',
  'STAFF_DEACTIVATED',
  'FORCE_LOGOUT',
  'STAFF_PASSWORD_RESET',
  'ADMIN_PASSWORD_RESET',
  'ADMIN_TOTP_RESET',
  'ADMIN_CREATED',
  'PASSWORD_CHANGE',
] as const

export interface AuditFilters {
  actorId?: string
  action?: string
  entity?: string
  entityId?: string
  dateFrom?: string
  dateTo?: string
  search?: string
  critical?: boolean
}

export interface AuditPage {
  items: {
    id: string
    actorId: string | null
    actorName: string | null
    actorRole: string | null
    action: string
    entity: string
    entityId: string | null
    meta: string | null
    ip: string | null
    createdAt: string
    critical: boolean
  }[]
  nextCursor: string | null
}

const PAGE_SIZE = 100

/** Décodage du cursor : "<ISO>|<id>" en base64url. */
function encodeCursor(createdAt: Date, id: string) {
  return Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url')
}
function decodeCursor(raw: string): { date: Date; id: string } | null {
  try {
    const [iso, id] = Buffer.from(raw, 'base64url').toString('utf-8').split('|')
    if (!iso || !id) return null
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return null
    return { date: d, id }
  } catch {
    return null
  }
}

function buildWhere(f: AuditFilters) {
  const where: Record<string, unknown> = {}
  if (f.actorId) where.actorId = f.actorId
  if (f.action) where.action = f.action
  if (f.entity) where.entity = f.entity
  if (f.entityId) where.entityId = { contains: f.entityId }
  if (f.dateFrom || f.dateTo) {
    where.createdAt = {
      ...(f.dateFrom ? { gte: new Date(f.dateFrom) } : {}),
      ...(f.dateTo ? { lte: new Date(f.dateTo) } : {}),
    }
  }
  if (f.critical && !f.action) where.action = { in: CRITICAL_ACTIONS }
  // action explicite : prioritaire (le filtre critical reste informatif pour l'UI)
  if (f.search) where.meta = { contains: f.search }
  return where
}

export async function listAudit(filters: AuditFilters, cursor?: string): Promise<AuditPage> {
  const where = buildWhere(filters)
  const cur = cursor ? decodeCursor(cursor) : null
  if (cur) {
    // keyset strict : (createdAt < cur.date) OR (createdAt == cur.date AND id < cur.id)
    where.OR = [{ createdAt: { lt: cur.date } }, { AND: [{ createdAt: cur.date }, { id: { lt: cur.id } }] }]
  }
  const rows = await db.auditLog.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: PAGE_SIZE,
    include: { actor: { select: { name: true, role: true } } },
  })
  const items = rows.map((r) => ({
    id: r.id,
    actorId: r.actorId,
    actorName: r.actor?.name ?? null,
    actorRole: r.actor?.role ?? null,
    action: r.action,
    entity: r.entity,
    entityId: r.entityId,
    meta: r.meta,
    ip: r.ip,
    createdAt: r.createdAt.toISOString(),
    critical: (CRITICAL_ACTIONS as readonly string[]).includes(r.action),
  }))
  const last = items[items.length - 1]
  return {
    items,
    nextCursor: rows.length === PAGE_SIZE && last ? encodeCursor(new Date(last.createdAt), last.id) : null,
  }
}

const CSV_MAX = 10_000

export async function exportAuditCsv(filters: AuditFilters): Promise<{ header: string[]; rows: unknown[][]; truncated: boolean }> {
  const where = buildWhere(filters)
  const rows = await db.auditLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: CSV_MAX + 1,
    include: { actor: { select: { name: true, role: true, email: true } } },
  })
  const truncated = rows.length > CSV_MAX
  const sliced = truncated ? rows.slice(0, CSV_MAX) : rows
  return {
    header: ['timestamp', 'actorEmail', 'actorRole', 'action', 'entity', 'entityId', 'meta'],
    rows: sliced.map((r) => [r.createdAt.toISOString(), r.actor?.email ?? 'system', r.actorRole ?? r.actor?.role ?? '', r.action, r.entity, r.entityId ?? '', r.meta ?? '']),
    truncated,
  }
}

/** Facettes : actions distinctes (avec count) + entités distinctes + liste staff (filtre acteur). */
export async function auditFacets() {
  const [actions, entities, staff] = await Promise.all([
    db.auditLog.groupBy({ by: ['action'], _count: { action: true }, orderBy: { _count: { action: 'desc' } } }),
    db.auditLog.findMany({ distinct: ['entity'], select: { entity: true }, orderBy: { entity: 'asc' } }),
    db.user.findMany({
      where: { role: { in: ['ADMIN', 'COMMERCIAL', 'OPERATIONS'] } },
      select: { id: true, name: true, role: true },
      orderBy: { name: 'asc' },
    }),
  ])
  return {
    actions: actions.map((a) => ({ action: a.action, count: a._count.action })),
    entities: entities.map((e) => e.entity),
    staff,
  }
}
